// app.js
const express = require('express');
const cookieParser = require('cookie-parser');
const apiRoutes = require('./api');         // 실제 경로 맞게 조정
const transcribeRoutes = require('./Transcribe'); // 예시

const app = express();

// CORS 설정 (필요시 운영 환경 도메인 및 옵션 변경)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', 'https://main.memoriatest.kro.kr');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// 기본 미들웨어
app.use(express.json());
app.use(cookieParser());

// 라우터 미들웨어 등록
app.use('/api', apiRoutes);
app.use('/transcribe', transcribeRoutes);

// 에러 핸들링 미들웨어
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.stack || err);
  res.status(500).json({ success: false, message: '서버 내부 오류' });
});

module.exports = app;
