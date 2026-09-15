# 블로그스팟 자동 포스팅 서비스

챗봇과 대화해서 블로그 주제를 정하고, Gemini API(무료)로 글을 생성한 뒤 Blogger(블로그스팟)에 자동 업로드합니다.

## 1. 준비물 발급받기

### (1) Gemini API 키 (무료, 신용카드 불필요)
1. https://aistudio.google.com/apikey 접속 → 구글 계정으로 로그인
2. "Create API key" 클릭 → 새 프로젝트 생성 또는 기존 프로젝트 선택
3. 생성된 키를 복사 (AIza로 시작함)
4. `gemini-2.5-flash-lite` 모델 기준 하루 1,000회까지 무료 (신용카드 등록 안 해도 됨)
   - 사용량/한도는 https://aistudio.google.com 에서 확인 가능

### (2) Google Cloud - OAuth 클라이언트
1. https://console.cloud.google.com 접속 → 새 프로젝트 생성
2. "API 및 서비스" → "라이브러리"에서 **Blogger API v3** 검색 후 "사용(Enable)" 클릭
3. "API 및 서비스" → "OAuth 동의 화면" 이동
   - User Type: **외부(External)** 선택
   - 앱 이름, 본인 이메일 등 필수 항목만 채우고 저장 (게시 상태는 "테스트"로 둬도 됨)
   - **"테스트 사용자" 섹션에서 본인 구글 계정 이메일을 반드시 추가** ← 이걸 빼먹으면 로그인이 막힙니다
4. "사용자 인증 정보" → "사용자 인증 정보 만들기" → "OAuth 클라이언트 ID" → 유형: **웹 애플리케이션** (데스크톱 앱 아님!)
5. "승인된 리디렉션 URI"에 **정확히** 아래를 추가 (오타/슬래시 하나까지 동일해야 함):
   ```
   http://localhost:3000/auth/google/callback
   ```
6. 발급된 "클라이언트 ID"와 "클라이언트 보안 비밀번호"를 복사해서 `.env`의 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`에 붙여넣기

### (3) 블로그 ID 확인
- https://www.blogger.com 대시보드 접속 → 본인 블로그의 URL 확인
  예: `https://www.blogger.com/blog/posts/1234567890123456789`
  → `1234567890123456789` 부분이 `BLOG_ID`

## 2. 설치

```bash
npm install
cp .env.example .env
```

`.env` 파일을 열어 위에서 발급받은 값들을 채워 넣으세요.

## 3. 실행

```bash
npm start
```

브라우저에서 http://localhost:3000 접속

## 4. 최초 1회 구글 인증

화면 우측 상단 "구글 인증 필요" 배지를 클릭하거나 직접
http://localhost:3000/auth/google 접속 → 구글 로그인 및 동의

인증이 끝나면 `tokens.json` 파일에 인증 정보가 저장되고,
이후에는 access token이 자동으로 갱신되어 다시 로그인할 필요 없습니다.

## 5. 사용법

1. 채팅창에 대화를 시작 → 챗봇이 주제를 추천 (응답 기다리는 동안 "•••" 타이핑 표시가 뜹니다)
2. 원하는 주제가 나오면 챗봇이 "주제 확정"이라고 알려줌
3. 톤(친근하게/전문적으로/캐주얼하게/후기 형식)과 분량(짧게/보통/길게)을 선택
4. "이 주제로 글 생성하기" 버튼 클릭 → 본문과 추천 라벨이 자동 생성
5. 필요하면 "수정" 버튼으로 제목·본문을 직접 고치고, 라벨도 추가/삭제 가능
6. 발행 방식 선택:
   - **지금 바로 발행** — 즉시 블로그에 공개
   - **임시저장** — 초안으로만 저장, 나중에 블로그스팟에서 직접 발행
   - **예약 발행** — 날짜/시간을 지정하면 그 시각에 자동으로 발행됨
7. "블로그스팟에 업로드" 클릭 → 확인 팝업에서 내용 확인 후 "확인, 업로드" 클릭

### 발행 실패 시 자동 재시도 / 기록

- 업로드가 실패하면 서버가 2초, 4초 간격으로 최대 3번까지 자동으로 다시 시도합니다.
- 3번 모두 실패하면 화면에 실패 이유와 "다시 시도" 버튼이 뜨고, 우측 "발행 기록" 패널에도 남습니다.
- 발행 기록 패널에서는 성공/재시도 중/실패 상태와 시도 횟수를 확인할 수 있고, 실패한 항목은 언제든 같은 내용으로 재시도할 수 있습니다.
- 기록은 프로젝트 폴더의 `publish-log.json`에 저장되며(최근 100건), `tokens.json`처럼 외부에 공유하지 않는 게 좋습니다.

## 구글 로그인(인증)이 안 될 때

`/auth/google` 접속 시 오류가 나면 화면 맨 위에 뜨는 **제목 문구**를 보고 아래에서 찾아보세요.

| 화면에 뜨는 문구 | 원인 | 해결 |
|---|---|---|
| "액세스 차단됨", "이 앱은 테스트 중" | 본인 계정이 테스트 사용자로 등록 안 됨 | OAuth 동의 화면 → 테스트 사용자에 본인 이메일 추가 |
| "오류 400: redirect_uri_mismatch" | 리디렉션 URI가 `.env`와 콘솔 설정이 다름 | 두 곳 다 `http://localhost:3000/auth/google/callback` 로 정확히 일치시키기 |
| "이 앱은 Google에서 확인하지 않았습니다" | 앱이 아직 게시 검토 전 (정상, 테스트 단계에서 흔함) | "고급" 클릭 → "(앱 이름)(안전하지 않음)으로 이동" 클릭해서 계속 진행 |
| "액세스 권한이 없습니다 / 403" | Blogger API가 활성화 안 됨 | API 라이브러리에서 Blogger API v3 "사용" 여부 재확인 |
| 콜백 후 브라우저에서 "이 사이트에 연결할 수 없음" | 서버(`npm start`)가 꺼져 있음 | 인증 전에 서버를 먼저 실행해두기 |

## 6. Netlify로 배포하기 (무료, 24시간 슬립 없음)

Netlify Functions는 Render처럼 "일정 시간 안 쓰면 잠드는" 서버가 아니라, 요청이 올 때마다 즉시 실행되는 서버리스 방식이라 슬립/시간제한 걱정이 없습니다. 무료 플랜은 카드 등록도 필요 없습니다(대신 매달 요청/실행시간 한도가 있는데, 개인용으로는 넉넉합니다).

이 프로젝트는 이미 Netlify 배포용으로 구성되어 있습니다 (`netlify.toml`, `netlify/functions/api.js`, `app.js`).

### (1) 로컬에서 Netlify 방식으로 미리 테스트 (선택)

```bash
npm install
npm install -g netlify-cli   # 최초 1회만
netlify dev
```

`netlify dev`는 `npm start`와 달리 실제 배포와 똑같은 구조(정적 파일 + 함수)로 로컬에서 돌려볼 수 있습니다.

### (2) GitHub에 올리고 Netlify에 연결

1. 이 프로젝트를 GitHub 저장소로 올립니다 (`tokens.json`, `.env`, `publish-log.json`은 `.gitignore`에 이미 포함되어 있어 올라가지 않습니다).
2. https://app.netlify.com 접속 → "Add new site" → "Import an existing project" → GitHub 저장소 선택
3. 빌드 설정은 `netlify.toml`에 이미 다 들어있어서 그대로 "Deploy" 하면 됩니다.

### (3) 환경 변수 등록

Netlify 사이트 대시보드 → **Site configuration → Environment variables**에서 `.env`에 있던 값들을 그대로 하나씩 추가하세요.

- `GEMINI_API_KEY`, `GEMINI_MODEL`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` → **배포된 실제 주소**로 넣어야 합니다. 예: `https://your-site.netlify.app/auth/google/callback`
- `BLOG_ID`

값을 추가/수정한 뒤에는 "Trigger deploy"로 한 번 재배포해야 반영됩니다.

### (4) Google Cloud Console 리디렉션 URI도 업데이트

`console.cloud.google.com` → OAuth 클라이언트 → "승인된 리디렉션 URI"에 로컬 주소 대신(또는 추가로) 배포 주소를 등록하세요:
```
https://your-site.netlify.app/auth/google/callback
```

### (5) 배포된 사이트에서 인증 & 확인

배포 완료 후 `https://your-site.netlify.app` 접속 → 화면 우측 상단 "구글 인증 필요" 배지 클릭해서 인증을 다시 진행하면 됩니다.

### Netlify 배포 시 알아둘 점

- **저장 방식이 자동으로 바뀝니다**: 로컬에서는 `tokens.json`/`publish-log.json` 파일에 저장하지만, Netlify에서는 파일 시스템이 요청마다 초기화되기 때문에 **Netlify Blobs**(Netlify 자체 저장소, 무료 포함)를 자동으로 대신 사용하도록 이미 구성돼 있습니다. 별도 설정 없이 그대로 동작합니다.
- **함수 실행 시간 제한(10초)**: 무료 플랜의 Netlify Function은 한 번 호출에 10초 제한이 있습니다. Gemini 응답이 길어서 10초를 넘기면 "글 생성하기"가 타임아웃될 수 있습니다. 이 경우 분량을 "짧게"로 시도하거나, 유료 플랜(타임아웃이 늘어남)을 고려하세요.
- **오프라인 자동 재시도**: `publishWithRetry`가 2초·4초 간격으로 최대 3번 재시도하는데, 재시도 대기 시간까지 합치면 함수 실행이 길어질 수 있습니다. 마찬가지로 10초 제한에 걸릴 수 있으니, 계속 실패하면 화면의 "다시 시도" 버튼으로 수동 재시도하는 편이 안전합니다.

## 주의사항

- `tokens.json`, `.env` 파일은 **절대 외부에 공유하거나 깃허브에 올리지 마세요** (계정 접근 권한이 담겨 있음)
- 실제 서비스로 배포하려면 HTTPS, 세션 관리, 여러 사용자 지원 등 추가 작업이 필요합니다.
  지금 코드는 "혼자 쓰는 개인용 자동화 도구" 기준입니다.
