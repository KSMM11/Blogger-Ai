// ---------- 저장소 헬퍼 ----------
// Netlify Functions는 파일 시스템이 요청마다 초기화되므로(영구 저장 불가),
// Netlify 환경에서는 Netlify Blobs를 쓰고, 로컬(npm start)에서는 기존처럼 JSON 파일을 쓴다.
const fs = require('fs');
const path = require('path');

const IS_NETLIFY = process.env.NETLIFY === 'true' || process.env.NETLIFY_DEV === 'true';

const TOKEN_PATH = path.join(__dirname, 'tokens.json');
const LOG_PATH = path.join(__dirname, 'publish-log.json');

let _store = null;
function blobsStore() {
  if (!_store) {
    const { getStore } = require('@netlify/blobs');
    _store = getStore('blogspot-auto');
  }
  return _store;
}

async function loadTokens() {
  if (IS_NETLIFY) {
    const data = await blobsStore().get('tokens', { type: 'json' });
    return data || null;
  }
  if (!fs.existsSync(TOKEN_PATH)) return null;
  return JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
}

async function saveTokens(tokens) {
  if (IS_NETLIFY) {
    await blobsStore().setJSON('tokens', tokens);
    return;
  }
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
}

async function loadLog() {
  if (IS_NETLIFY) {
    const data = await blobsStore().get('publish-log', { type: 'json' });
    return data || [];
  }
  if (!fs.existsSync(LOG_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(LOG_PATH, 'utf8'));
  } catch {
    return [];
  }
}

async function saveLog(log) {
  const trimmed = log.slice(0, 100);
  if (IS_NETLIFY) {
    await blobsStore().setJSON('publish-log', trimmed);
    return;
  }
  fs.writeFileSync(LOG_PATH, JSON.stringify(trimmed, null, 2));
}

module.exports = { IS_NETLIFY, loadTokens, saveTokens, loadLog, saveLog };
