// 로컬 개발용 진입점: node server.js (또는 npm start)로 실행한다.
// 실제 라우트/로직은 app.js에 있고, 이 파일은 그걸 불러와서 포트에 띄우기만 한다.
// Netlify 배포 시에는 이 파일 대신 netlify/functions/api.js가 같은 app.js를 사용한다.
const app = require('./app');

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`서버 실행 중: http://localhost:${PORT}`);
  console.log(`구글 인증이 아직 안 되어 있다면: http://localhost:${PORT}/auth/google`);
});
