require('dotenv').config();
const express = require('express');
const path = require('path');
const fetch = require('node-fetch');
const { OAuth2Client } = require('google-auth-library');
const { IS_NETLIFY, loadTokens, saveTokens, loadLog, saveLog } = require('./storage');

const app = express();
app.use(express.json());

// 로컬(npm start)에서는 이 서버가 정적 파일도 직접 서빙한다.
// Netlify에서는 public 폴더를 Netlify가 CDN으로 직접 서빙하므로 이 줄이 필요 없다.
if (!IS_NETLIFY) {
  app.use(express.static(path.join(__dirname, 'public')));
}

// 로컬에서는 기존과 동일하게 /api, /auth를 그대로 쓰고,
// Netlify Functions로 배포됐을 때는 함수 자체의 호출 경로(/.netlify/functions/api)가
// 곧 "/api" 역할을 하므로 그 아래에 /auth만 추가로 붙인다.
// (netlify.toml의 리다이렉트 규칙과 반드시 짝이 맞아야 한다.)
const API_PREFIX = IS_NETLIFY ? '/.netlify/functions/api' : '/api';
const AUTH_PREFIX = IS_NETLIFY ? '/.netlify/functions/api/auth' : '/auth';
const apiRouter = express.Router();
const authRouter = express.Router();

// ---------- Google OAuth 클라이언트 ----------
const oauth2Client = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

let tokensLoaded = false;
async function ensureTokensLoaded() {
  if (tokensLoaded) return;
  const tokens = await loadTokens();
  if (tokens) oauth2Client.setCredentials(tokens);
  tokensLoaded = true;
}

// 새 토큰 발급/갱신 시마다 저장소에 저장
oauth2Client.on('tokens', async (tokens) => {
  try {
    const existing = (await loadTokens()) || {};
    const merged = { ...existing, ...tokens };
    await saveTokens(merged);
    tokensLoaded = true;
  } catch (err) {
    console.error('토큰 저장 실패:', err);
  }
});

async function isGoogleAuthed() {
  await ensureTokensLoaded();
  const tokens = await loadTokens();
  return !!tokens;
}

// ---------- 1) 최초 1회: 구글 로그인/인증 ----------
authRouter.get('/google', (req, res) => {
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline', // refresh_token을 받기 위해 필수
    prompt: 'consent',      // 매번 동의 화면을 띄워 refresh_token을 확실히 받음
    scope: [
      'https://www.googleapis.com/auth/blogger',
    ],
  });
  res.redirect(url);
});

authRouter.get('/google/callback', async (req, res) => {
  try {
    const { code } = req.query;
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    await saveTokens(tokens);
    tokensLoaded = true;
    res.send('구글 인증이 완료되었습니다! 이 창을 닫고 서비스로 돌아가세요.');
  } catch (err) {
    console.error(err);
    res.status(500).send('인증 실패: ' + err.message);
  }
});

// ---------- 발행 기록(로그) 저장소 ----------
// 성공/실패/재시도 이력을 남겨서, 실패했을 때 원인을 확인하고
// 같은 내용으로 다시 시도하거나, 필요 없는 기록은 삭제할 수 있게 한다.
async function addLogEntry(entry) {
  const log = await loadLog();
  log.unshift(entry);
  await saveLog(log);
  return entry;
}
async function updateLogEntry(id, patch) {
  const log = await loadLog();
  const idx = log.findIndex((e) => e.id === id);
  if (idx >= 0) {
    log[idx] = { ...log[idx], ...patch };
    await saveLog(log);
    return log[idx];
  }
  return null;
}
async function deleteLogEntry(id) {
  const log = await loadLog();
  const idx = log.findIndex((e) => e.id === id);
  if (idx < 0) return false;
  log.splice(idx, 1);
  await saveLog(log);
  return true;
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

apiRouter.get('/auth-status', async (req, res) => {
  res.json({ authed: await isGoogleAuthed() });
});

// ---------- 2) 챗봇: 주제 상담 + 본문 생성 (Gemini API - 무료 티어) ----------
async function callGemini(messages, system) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  // Claude 스타일 messages({role:'user'|'assistant', content}) -> Gemini 스타일(role:'user'|'model', parts)로 변환
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const body = { contents };
  if (system) {
    body.systemInstruction = { parts: [{ text: system }] };
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Gemini API 오류 (${resp.status}): ${text}`);
  }
  const data = await resp.json();
  const candidate = data.candidates && data.candidates[0];
  if (!candidate) {
    throw new Error('Gemini API가 빈 응답을 반환했습니다: ' + JSON.stringify(data));
  }
  return candidate.content.parts.map((p) => p.text || '').join('\n');
}

// 대화형 주제 상담 챗봇
apiRouter.post('/chat', async (req, res) => {
  try {
    const { messages } = req.body; // [{role:'user'|'assistant', content:'...'}, ...]
    const system = `너는 블로그 주제를 함께 정해주는 상담 챗봇이야.
사용자와 대화하면서 관심사, 트렌드, 수익성(광고 클릭 가능성)을 고려해 구체적인 블로그 주제를 추천해.
사용자가 주제를 확정하면 마지막에 반드시 아래 형식으로 명확히 표시해:
[TOPIC_CONFIRMED] 확정된 주제 제목
그 전까지는 자연스럽게 대화하며 후보를 좁혀나가.`;
    const reply = await callGemini(messages, system);
    res.json({ reply });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 확정된 주제로 실제 블로그 글 본문 생성
apiRouter.post('/generate-post', async (req, res) => {
  try {
    const { topic, tone, length } = req.body;
    const system = `너는 전문 블로그 작가야. 검색엔진 최적화(SEO)를 고려해서 글을 써.
결과는 반드시 JSON 형식으로만 응답해. 다른 텍스트는 절대 포함하지 마.
labels는 이 글에 어울리는 블로그 라벨(태그) 2~5개를 짧은 한글 단어로 제안해.
형식: {"title": "글 제목", "html": "<p>본문 HTML</p>...", "labels": ["라벨1", "라벨2"]}`;
    const userMsg = `주제: ${topic}
톤: ${tone || '친근하고 정보성 있게'}
분량: ${length || '1000자 내외'}
이 주제로 블로그 글을 써줘.`;
    const raw = await callGemini([{ role: 'user', content: userMsg }], system);
    const clean = raw.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(clean);
    if (!Array.isArray(parsed.labels)) parsed.labels = [];
    res.json(parsed);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ---------- 3) Blogger API로 자동 업로드 (즉시발행 / 임시저장 / 예약발행) ----------
// googleapis 패키지 대신, 가벼운 google-auth-library + REST 호출을 사용한다
// (Netlify Functions 번들 용량을 작게 유지하기 위함).
async function bloggerFetch(urlPath, options = {}) {
  await ensureTokensLoaded();
  const { token } = await oauth2Client.getAccessToken();
  if (!token) throw new Error('구글 인증이 필요합니다. /auth/google 로 먼저 인증해주세요.');

  const resp = await fetch(`https://www.googleapis.com/blogger/v3${urlPath}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error((data.error && data.error.message) || `Blogger API 오류 (${resp.status})`);
  }
  return data;
}

// 실패하면 잠시 대기 후 자동으로 몇 번 더 시도하고, 매 시도 결과를 기록으로 남긴다.
async function attemptPublish(payload) {
  const { title, html, isDraft, scheduledAt, labels } = payload;

  const requestBody = { title, content: html };
  if (Array.isArray(labels) && labels.length > 0) {
    requestBody.labels = labels;
  }
  // scheduledAt(예: "2026-09-20T09:00:00+09:00")이 오면 예약 발행으로 처리
  // Blogger는 isDraft=false + published를 미래 시각으로 지정하면 그 시각에 자동 발행되도록 예약한다
  if (scheduledAt) {
    requestBody.published = new Date(scheduledAt).toISOString();
  }

  const params = new URLSearchParams({
    isDraft: String(scheduledAt ? false : !!isDraft),
  });

  return bloggerFetch(`/blogs/${process.env.BLOG_ID}/posts?${params}`, {
    method: 'POST',
    body: JSON.stringify(requestBody),
  });
}

const PUBLISH_MAX_ATTEMPTS = 3;
const PUBLISH_RETRY_DELAY_MS = 2000; // 시도 사이 대기 시간(고정 지연 + 시도 횟수만큼 증가)

async function publishWithRetry(payload, logId) {
  let lastErr;
  for (let attempt = 1; attempt <= PUBLISH_MAX_ATTEMPTS; attempt++) {
    try {
      const data = await attemptPublish(payload);
      await updateLogEntry(logId, {
        status: 'success',
        url: data.url,
        attempts: attempt,
        error: null,
        finishedAt: new Date().toISOString(),
      });
      return data;
    } catch (err) {
      lastErr = err;
      const willRetry = attempt < PUBLISH_MAX_ATTEMPTS;
      await updateLogEntry(logId, {
        status: willRetry ? 'retrying' : 'failed',
        attempts: attempt,
        error: err.message,
        finishedAt: new Date().toISOString(),
      });
      if (willRetry) {
        await sleep(PUBLISH_RETRY_DELAY_MS * attempt);
      }
    }
  }
  throw lastErr;
}

apiRouter.post('/publish', async (req, res) => {
  if (!(await isGoogleAuthed())) {
    return res.status(401).json({ error: '먼저 /auth/google 로 구글 인증을 완료하세요.' });
  }
  const { title, html, isDraft, scheduledAt, labels } = req.body;
  const payload = { title, html, isDraft, scheduledAt, labels };
  const logId = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

  await addLogEntry({
    id: logId,
    title,
    mode: scheduledAt ? 'schedule' : isDraft ? 'draft' : 'publish',
    payload,
    status: 'pending',
    attempts: 0,
    error: null,
    url: null,
    createdAt: new Date().toISOString(),
  });

  try {
    const data = await publishWithRetry(payload, logId);
    res.json({
      success: true,
      url: data.url,
      status: data.status,
      published: data.published,
      logId,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message, logId, attempts: PUBLISH_MAX_ATTEMPTS });
  }
});

// 발행 기록 조회 (최근 순)
apiRouter.get('/publish-log', async (req, res) => {
  const log = await loadLog();
  res.json({ log: log.slice(0, 30) });
});

// 실패했던 발행을 같은 내용으로 다시 시도
apiRouter.post('/publish-log/:id/retry', async (req, res) => {
  if (!(await isGoogleAuthed())) {
    return res.status(401).json({ error: '먼저 /auth/google 로 구글 인증을 완료하세요.' });
  }
  const log = await loadLog();
  const entry = log.find((e) => e.id === req.params.id);
  if (!entry) {
    return res.status(404).json({ error: '해당 기록을 찾을 수 없습니다.' });
  }
  try {
    const data = await publishWithRetry(entry.payload, entry.id);
    res.json({ success: true, url: data.url, status: data.status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 발행 기록 삭제 (실패한 기록 등 목록에서 지우기)
apiRouter.delete('/publish-log/:id', async (req, res) => {
  const removed = await deleteLogEntry(req.params.id);
  if (!removed) {
    return res.status(404).json({ error: '해당 기록을 찾을 수 없습니다.' });
  }
  res.json({ success: true });
});

// ---------- 4) 최근 발행 글 목록 (대시보드용) ----------
async function listPosts(status) {
  const params = new URLSearchParams({
    maxResults: '15',
    fetchBodies: 'false',
    status,
  });
  const data = await bloggerFetch(`/blogs/${process.env.BLOG_ID}/posts?${params}`);
  return data.items || [];
}

apiRouter.get('/posts', async (req, res) => {
  try {
    if (!(await isGoogleAuthed())) {
      return res.json({ authed: false, posts: [] });
    }
    if (!process.env.BLOG_ID) {
      return res.json({ authed: true, posts: [], error: 'BLOG_ID가 .env에 설정되지 않았습니다.' });
    }

    const statuses = ['live', 'draft', 'scheduled'];
    const results = await Promise.allSettled(statuses.map((status) => listPosts(status)));

    let posts = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        r.value.forEach((item) => {
          posts.push({
            title: item.title,
            url: item.url,
            published: item.published,
            updated: item.updated,
            status: (item.status || statuses[i]).toLowerCase(),
          });
        });
      }
    });

    posts.sort((a, b) => {
      const da = new Date(a.published || a.updated || 0).getTime();
      const db = new Date(b.published || b.updated || 0).getTime();
      return db - da;
    });

    res.json({ authed: true, posts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.use(API_PREFIX, apiRouter);
app.use(AUTH_PREFIX, authRouter);

module.exports = app;
