const http = require('http');
const app = require('./app');
const logger = require('./Utils/logger');

const server = http.createServer(app);
server.setTimeout(600000); // 10분 타임아웃 설정

const PORT = 7001;
server.listen(PORT, '0.0.0.0', () => {
  logger.info(`✅ 서버 실행 중: https://stt.memoriatest.kro.kr`);
});
