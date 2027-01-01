// src/app.js

// 1.  모듈 로드 & 환경 변수 설정
require('dotenv').config();
const express = require('express');


const cookieParser = require('cookie-parser');
const app = express();
const jwt = require('jsonwebtoken');
const compression = require('compression') // 전송 압축용 미들웨어
//const helmet = require('helmet'); //XSS, 클라재킹, MIME 스니핑 등의 공격 방어용. 9월 이후 적용 예정

const { Server } = require('socket.io'); // Socket.io Server class
const http = require('http'); // HTTP 서버 생성용
const WebSocket = require('ws');
const WebSocketJsonStream = require('@teamwork/websocket-json-stream');
const server = http.createServer(app); // HTTP 서버 생성
const wss = new WebSocket.Server({ server });

const cors = require('cors');
const path = require('path');

const apiRouter = require('./routes/api'); // 로그인 라우터
const authRouter = require('./routes/auth'); // 로그인 후 라우터
const geminiRouter = require('./routes/gemini'); //gemini 라우터
const passport = require('passport');

// 구글 카카오 로컬 네이버 로그인 전략 불러오기
const { strategy: googleStrategy } = require('./passport/googleStrategy');
const { strategy: kakaoStrategy } = require('./passport/kakaoStrategy');
const { strategy: localStrategy } = require('./passport/localStrategy');
const { strategy: naverStrategy } = require('./passport/naverStrategy');



//__________________________________________________________________________
//2. 전역 미들웨어 설정

app.set('trust proxy', 1);

// 로그인 유지 체크 미들웨어
const checkLoggedIn = (req, res, next) => {
  const token = req.headers['authorization']?.split(' ')[1];
  if (token) {
    try {
      // 알고리즘 명시적 지정 필요
      const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
        algorithms: ['HS256']
      });
      req.user = decoded;
      return res.redirect('/main');
    } catch (e) {
      console.error('JWT verification failed:', e.message);
      console.log('🍪가 상했습니다. 새 🍪를 받으세요.'
      )
    }
  }
  next();
};

//XSS 공격 방지용 보안 메커니즘. 나중에 CDN 스크립트, inline 스크립트를 아레애 작성하여 보안 높이기 (선택사항)
// app.use(helmet({
//   contentSecurityPolicy: {
//     directives: {
//       ...helmet.contentSecurityPolicy.getDefaultDirectives(), // 기본 설정 유지
//       scriptSrc: [
//         "'self'",                               // 자체 도메인
//         "https://cdn.jsdelivr.net",             // jwt-decode CDN 허용
//         "'unsafe-inline'",                       // 인라인 스크 주의)
//        "'https://unpkg.com/reconnecting-websocket@4.4.0/dist/reconnecting-websocket-iife.min.js'",
//    "'https://unpkg.com/sharedb-client-browser@5.2.2/dist/sharedb-client-umd.cjs'"
//    "'https://unpkg.com/sharedb-client-browser@5.2.2/dist/ot-json1-umd.cjs'"
//       ]
//     }
//   }
// })); 

// 전송크기 압축용 미들웨어 
app.use(compression());

// CORS ( 프론트엔드와 통신 허용) 미들웨어
app.use(cors({
  origin: [
    'https://main.memoriatest.kro.kr', // 실제 서비스 도메인임
    /*------------------for test ------------*/
    'https://login.memoriatest.kro.kr:5000', // 테스트용 도메인 2
    'http://localhost:3000', // 로컬 테스트용 도메인(프론트)
    'http://localhost:5000', // 로컬 테스트용 도메인(백엔드)
  ], // 허용할 도메인들 
  credentials: true,
  // methods: ['GET', 'POST', 'PUT', 'DELETE'], // 필요한 메서드만 명시
  allowedHeaders: ['Content-Type', 'Authorization', 'Provider'],
  exposedHeaders: ['set-cookie']
}));

// 쿠키 파싱 설정(req.cookies 사용 목적) 미들웨어
app.use(cookieParser());

// JSON, URL-encoded 데이터 파싱 미들웨어
app.use(express.json({ limit: '100mb' }));

// HTML 폼 데이터 처리용 미들웨어
app.use(express.urlencoded({ limit: '100mb', extended: true }));

// 로그인 전략용 미들웨어
app.use(passport.initialize());



//__________________________________________________________________________
// 3. 라우터 등록

app.use('/api', apiRouter);
app.use('/auth', authRouter);
app.use('/gemini', geminiRouter);


//__________________________________________________________________________
// 4. 패스포트 전략 등록 
kakaoStrategy(passport);
googleStrategy(passport);
naverStrategy(passport);
localStrategy(passport);


//__________________________________________________________________________
// 5. 정적 파일 제공

app.use(express.static(path.join(__dirname, '..', 'public')));

//__________________________________________________________________________
// 6. HTML 라우트
app.get('/', checkLoggedIn, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});
app.get('/main', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'main.html'));
});
app.get('/signup', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'signup.html'));
});
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});

//__________________________________________________________________________
// 7.socketIO 라우트

const io = new Server(server, {
  path: '/socket.io/',
  cors: {
    origin: [
      'https://login.memoriatest.kro.kr',
      'https://main.memoriatest.kro.kr',
      //'http://localhost:3000'
    ],
    credentials: true,
    methods: ['GET', 'POST']
  },
  transports: ['polling', 'websocket'], // 둘 다 지원
  allowUpgrades: true
});
require('./socket')(io);


//__________________________________________________________________________
// 8.WebSocketJSONStream 라우트



const sharedbBackend = require('./sharedb');
sharedbBackend.initShareDB(io);
wss.on('connection', (ws, req) => {

  if (req.url.startsWith('/ws/')) {
    const stream = new WebSocketJsonStream(ws);

    sharedbBackend.listen(stream, req);
  } else {
    // 다른 WS 요청(있다면) 닫기
    ws.close();
  }
});


//__________________________________________________________________________
// END. 서버 실행
server.listen(5000, '0.0.0.0', () => {
  console.log('Server started on https://login.memoriatest.kro.kr/');
});