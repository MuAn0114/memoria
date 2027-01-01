//src/routes/auth.js

require('dotenv').config();

const bcrypt = require('bcrypt')
const nodemailer = require('nodemailer');
const express = require('express');
const passport = require('passport');
const jwt = require('jsonwebtoken');

const router = express.Router();
const verificationStore = {};
const { getUser, createUser, saveRefreshToken, checkEmailExists } = require('../DB');
const saltRounds = 10;

const defaultRedirection = 'https://main.memoriatest.kro.kr/main'


const allowedDomains = [
  'https://main.memoriatest.kro.kr/',
  'https://login.memoriatest.kro.kr/'
];

function generateCode() { // 이메일 발송용 인증코드 생성하기
  return Math.floor(100000 + Math.random() * 900000).toString(); // 6자리
};

// 사용 예시 (관리자/발신자 계정 기준)

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER, // 본인 Gmail
    pass: process.env.EMAIL_PASS, // 앱 비밀번호
  }
});

function clearAuthCookies(req, res, next) {
  const cookieOptions = {
    domain: '.memoriatest.kro.kr',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  };
  // 모든 provider 쿠키 삭제
  ['local', 'google', 'kakao', 'naver'].forEach(provider => {
    res.clearCookie(`accessToken_${provider}`, cookieOptions);
    res.clearCookie(`refreshToken_${provider}`, cookieOptions);
  });
  next();
}

function encodeState(path = defaultRedirection) {
  return Buffer.from(path, 'utf8').toString('base64url');
}

function decodeState(s) {
  try {
    return Buffer.from(s, 'base64url').toString('utf8');
  } catch (err) { return defaultRedirection }
}



// 카카오 로그인 시작

router.get('/kakao', clearAuthCookies, (req, res, next) => {
  let redirectUrl = null;

  if (req.query.redirect) {
    redirectUrl = req.query.redirect;

    try {
      const url = new URL(redirectUrl);

      if (!allowedOrigins.includes(url.origin)) {
        console.warn('허가되지 않은 도메인:', url.origin);
        return res.status(400).json({ error: '허용되지 않은 도메인' });
      }
    } catch (error) {
      return res.status(400).json({ error: '잘못된 URL' });
    }
  }

  const returnPath = redirectUrl || defaultRedirection;
  const state = encodeState(returnPath);

  passport.authenticate('kakao', {
    session: false,
    state
  })(req, res, next);
});

// 카카오 로그인 콜백
router.get('/kakao/callback',
  passport.authenticate('kakao', { session: false, failureRedirect: '/login?error=auth_failed' }),
  (req, res) => {
    console.log('카카오 콜백 - req.user:', req.user);

    if (!req.user || !req.user.loginSuccess) {
      return res.redirect('/login?error=token_missing');
    }
    const redirectTo = req.query.state
      ? decodeState(req.query.state) : defaultRedirection;
    res.redirect(redirectTo);
  }
);

// 카카오 로그아웃 처리
router.get('/kakao/logout', (req, res) => {
  const KAKAO_LOGOUT_URL = `https://kauth.kakao.com/oauth/logout?client_id=${process.env.KAKAO_RESTAPI_KEY}&logout_redirect_uri=${encodeURIComponent('https://login.memoriatest.kro.kr/login')}`;
  res.redirect(KAKAO_LOGOUT_URL);
});


// 구글 로그인 시작 checking 나중에
router.get('/google', clearAuthCookies, (req, res, next) => {

  let redirectUrl = null;

  if (req.query.redirect) {
    redirectUrl = req.query.redirect;

    try {
      const url = new URL(redirectUrl);

      if (!allowedOrigins.includes(url.origin)) {
        console.warn('허가되지 않은 도메인:', url.origin);
        return res.status(400).json({ error: '허용되지 않은 도메인' });
      }
    } catch (error) {
      return res.status(400).json({ error: '잘못된 URL' });
    }
  }

  const returnPath = redirectUrl || defaultRedirection;
  const state = encodeState(returnPath);

  passport.authenticate('google', {
    session: false,
    scope: ['profile', 'email'],
    accessType: 'offline',
    prompt: 'consent',
    state
  })(req, res, next);
});

// 구글 로그인 콜백
router.get('/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: '/login?error=auth_failed' }),
  (req, res) => {
    if (!req.user || !req.user.loginSuccess) {
      return res.redirect('/login?error=token_missing');
    }
    const redirectTo = decodeState(req.query.state);
    res.redirect(redirectTo);
  }
);

// 네이버 로그인 시작
router.get('/naver', clearAuthCookies, (req, res, next) => {
let redirectUrl = null;

  if (req.query.redirect) {
    redirectUrl = req.query.redirect;

    try {
      const url = new URL(redirectUrl);

      if (!allowedOrigins.includes(url.origin)) {
        console.warn('허가되지 않은 도메인:', url.origin);
        return res.status(400).json({ error: '허용되지 않은 도메인' });
      }
    } catch (error) {
      return res.status(400).json({ error: '잘못된 URL' });
    }
  }



  
  const returnPath = redirectUrl || defaultRedirection;
  const state = encodeState(returnPath);

  passport.authenticate('naver', {
    session: false,
    state
  })(req, res, next);
});

// 네이버 로그인 콜백
router.get('/naver/callback',
  passport.authenticate('naver', { session: false, failureRedirect: '/login?error=auth_failed' }),
  (req, res) => {
    console.log('콜백 성공. 전달받은 사용자 데이터:', req.user);
    if (!req.user || !req.user.loginSuccess) {
      console.error('jwtAccess 누락. req.user:', req.user);
      return res.redirect('/login?error=token_missing');
    }
    const redirectTo = decodeState(req.query.state);
    res.redirect(redirectTo);
  }
);

//네이버 로그아웃 처리
router.get('/naver/logout', (req, res) => {
  const NAVER_LOGOUT_URL = `https://nid.naver.com/nidlogin.logout?url=${encodeURIComponent('https://login.memoriatest.kro.kr/login')}`;
  res.redirect(NAVER_LOGOUT_URL);
});





// 로컬 회원가입 
router.post('/signup', async (req, res) => {
  console.log('req.body:', req.body);
  const { id, password, nickname, email } = req.body; // id: 로컬 아이디, email: 이메일

  // 0. 입력값 검증
  if (!id || id.length < 4) {
    return res.status(400).json({ error: '아이디는 4자 이상이어야 합니다' });
  }
  if (!password || password.length < 4) {
    return res.status(400).json({ error: '비밀번호는 4자 이상이어야 합니다' });
  }
  if (!nickname) {
    return res.status(400).json({ error: '닉네임을 입력해주세요' });
  }
  if (!verificationStore[email]?.verified) {
    return res.status(400).json({ error: '이메일 인증이 완료되지 않았습니다.' });
  }

  // 1. 아이디 중복 체크 (subject_id에 id 저장)
  const existingUser = await getUser('local', id);
  if (existingUser) throw new Error('이미 가입된 아이디입니다');

  // 2. 비밀번호 해싱
  const hashedPassword = await bcrypt.hash(password, saltRounds);

  // 3. DB 저장
  const result = await createUser({
    provider: 'local',
    subject_id: id,
    email,
    nickname,
    profileImage: null,
    password: hashedPassword
  });


  if (!result.success) {
    return res.json({ success: false, message })
  }

  delete verificationStore[email];

  console.log("라우터 성공적")

  res.json({ success: true, message: '회원가입에 성공하였습니다' });
});


// 이메일 본인인증 코드 발송
router.post('/send-verification', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: '이메일을 입력하세요.' });

  const code = generateCode();
  console.log('인증 번호 :', code); // check: 이메일에 송신되는 코드 확인


  // 임시 저장 (실서비스는 Redis 등 사용)
  verificationStore[email] = {
    code: code,
    expiresAt: Date.now() + 180000, // 3분
    verified: false
  };


  // 이메일 발송
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: email,
    subject: '[Memoria] 이메일 인증 코드',
    text: `인증코드: ${code}\n3분 내에 입력해주세요.`
  });

  res.json({ success: true });
});

// 인증코드 검증 (이메일 인증) 
router.post('/verify-code', (req, res) => {
  const { email, code } = req.body;
  const record = verificationStore[email];
  if (!record) {
    console.log(`[인증코드검증]인증코드 누락`);
    return res.status(400).json({ error: '인증코드를 먼저 요청하세요.' });
  }
  if (Date.now() > record.expiresAt) {
    console.log(`[인증코드검증]인증코드 만료`);
    return res.status(400).json({ error: '인증코드가 만료되었습니다.' });
  }
  if (record.code !== code) {
    console.log(`[인증코드검증]인증코드 불일치`);
    return res.status(400).json({ error: '인증코드가 일치하지 않습니다.' });
  }
  // 인증 성공 시 인증 완료 상태로 변경 (예: 인증 플래그 저장)
  verificationStore[email].verified = true;

  console.log(`[인증코드검증] 성공`);
  res.json({ success: true });
});


// 초대 링크용 /login
router.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/login.html'));
});


// 로컬 로그인
router.post('/login', clearAuthCookies, (req, res, next) => {
  passport.authenticate('local', { session: false }, async (err, user, info) => {
    try {
      if (err) {
        console.error('Passport 인증 오류:', err);
        return res.status(500).json({ error: err.message });
      }
      if (!user) {
        console.warn('인증 실패:', info?.message || '원인 미상');
        return res.status(401).json({ error: info?.message || '로그인 실패' });
      }

      // JWT 액세스 토큰 생성
      const accessToken = jwt.sign(
        {
          provider: 'local',
          subject_id: user.subject_id,
          iss: 'memoria-auth',
          aud: 'memoria-front',
        },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: '15m' }
      );

      console.log(accessToken);
      // JWT 리프레시 토큰 생성 및 저장
      const refreshToken = jwt.sign(
        {
          provider: 'local',
          subject_id: user.subject_id,
          iss: 'memoria-auth',
          aud: 'memoria-front',
        },
        process.env.REFRESH_TOKEN_SECRET,
        { expiresIn: '7d' }
      );
      await saveRefreshToken('local', user.subject_id, refreshToken);

      // HTTP-only 쿠키에 리프레시 토큰 설정

      res.cookie('accessToken_local', accessToken, {
        domain: '.memoriatest.kro.kr',
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'None',
        maxAge: 15 * 60 * 1000
      });

      res.cookie('refreshToken_local', refreshToken, {
        domain: '.memoriatest.kro.kr',
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'None',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });


      const redirectTo = req.body.redirect || defaultRedirection;


      // JSON 액세스 토큰 반환
      return res.json({ successs: true, redirect: redirectTo });
    } catch (error) {
      console.error('로그인 처리 중 오류:', error);
      return res.status(500).json({ error: '서버 내부 오류' });
    }
  })(req, res, next);
});

//리프레시 토큰 리프레시
// src/routes/auth.js의 refresh 엔드포인트 수정

router.post('/refresh', async (req, res) => {
  try {

    // 1. 만료된 access token에서 provider 정보 추출
    let provider = null;
    let subject_id = null;

    // Authorization 헤더 또는 쿠키에서 만료된 토큰 확인
    const authHeader = req.headers.authorization;
    let expiredToken = authHeader?.split(' ')[1];

    if (!expiredToken) {
      // 쿠키에서 만료된 토큰 찾기
      const providers = ['local', 'google', 'kakao', 'naver'];
      for (const p of providers) {
        const cookieToken = req.cookies[`accessToken_${p}`];
        if (cookieToken) {
          expiredToken = cookieToken;
          provider = p;
          break;
        }
      }
    }

    if (expiredToken) {
      try {
        const decoded = jwt.decode(expiredToken);
        provider = decoded?.provider;
        subject_id = decoded?.subject_id;
      } catch (e) {
        console.error('토큰 디코딩 실패:', e);
      }
    }

    if (!provider) {
      return res.status(401).json({ error: 'Provider 정보를 찾을 수 없습니다' });
    }

    // 2. 해당 provider의 refresh token 확인
    const refreshToken = req.cookies[`refreshToken_${provider}`];
    if (!refreshToken) {
      return res.status(401).json({ error: `${provider} Refresh token이 없습니다` });
    }

    // 3. Refresh token 검증
    const refreshPayload = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);

    // 4. 새로운 access token 생성
    const newAccessToken = jwt.sign(
      {
        provider: refreshPayload.provider,
        subject_id: refreshPayload.subject_id
      },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: '15m' }
    );

    // 5. 새로운 refresh token 생성 (토큰 회전)
    const newRefreshToken = jwt.sign(
      {
        provider: refreshPayload.provider,
        subject_id: refreshPayload.subject_id
      },
      process.env.REFRESH_TOKEN_SECRET,
      { expiresIn: '7d' }
    );

    // 6. DB에 새로운 refresh token 저장
    await saveRefreshToken(refreshPayload.provider, refreshPayload.subject_id, newRefreshToken);

    // 7. 새로운 토큰을 쿠키로 설정
    res.cookie(`accessToken_${provider}`, newAccessToken, {
      domain: '.memoriatest.kro.kr',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      maxAge: 15 * 60 * 1000 // 15분
    });

    res.cookie(`refreshToken_${provider}`, newRefreshToken, {
      domain: '.memoriatest.kro.kr',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7일
    });

    res.json({
      success: true,
      accessToken: newAccessToken,
      message: '토큰이 성공적으로 새로고침되었습니다',
    });

  } catch (error) {
    console.error('토큰 새로고침 오류:', error);
    res.status(401).json({ success: false, error: 'Refresh token이 유효하지 않습니다' });
  }
});



// 로그아웃 처리 
router.post('/logout', async (req, res) => {
  // 1) 모든 토큰 쿠키를 무조건 삭제
  let provider = null;
  const providers = ['local', 'google', 'kakao', 'naver'];


  for (const p of providers) {
    if (req.cookies[`accessToken_${p}`]) {
      provider = p;
      break;
    }
  }

  const cookieOptions = {
    domain: '.memoriatest.kro.kr',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  };

  providers.forEach(p => {
    res.clearCookie(`accessToken_${p}`, cookieOptions);
    res.clearCookie(`refreshToken_${p}`, cookieOptions);
  });

  // 2) DB에 저장된 리프레시 토큰도 null 처리
  //    (만약 req.user를 얻는데 문제가 있다면 생략해도 무방)
  try {
    const cookieToken = req.cookies[`accessToken_${provider}`];
    if (cookieToken) {
      const decoded = jwt.verify(cookieToken, process.env.ACCESS_TOKEN_SECRET);
      await saveRefreshToken(decoded.provider, decoded.subject_id, null);
    }
  } catch (e) {
    console.warn('DB 토큰 삭제 실패:', e.message);
  }

  // 4. 카카오 사용자일 경우 
  if (provider === 'kakao') {
    return res.json({
      success: true,
      redirect: '/auth/kakao/logout'
    });
  }

  // 5. 네이버 사용자일 경우 
  if (provider === 'naver') {
    return res.json({
      success: true,
      redirect: '/auth/naver/logout'
    });
  }

  res.json({ success: true });
});

// 이메일 중복 검사 라우트 추가
router.get('/check-email', async (req, res) => {
  const { email } = req.query; // 이메일 가져옴
  // 이메일 존재함? 검사
  if (!email) return res.status(400).json({ error: '이메일을 입력해주세요' });

  try {
    const exists = await checkEmailExists(email); // DB에서 중복 검사
    if (exists) { // 중복 있으면 오류 
      return res.status(409).json({ error: '이미 사용 중인 이메일입니다' });
    }
    return res.status(200).json({ available: true });
  } catch (err) {
    console.error('이메일 확인 오류:', err);
    return res.status(500).json({ error: '서버 오류' });
  }
});

// TODO : 로그인 html에서 이 기능 구현하기
// 아이디 분실 지원
router.get('/forget-id', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: '이메일을 입력해주세요' });

  try {
    const result = await checkEmailExists(email);

    return res.status(200).json({ success: true, message: `잃어버린 ID는 ${result.subject_id}입니다` });

  } catch (err) {
    console.error('아이디 찾기 오류', err);
    return res.status(500).json({ error: '서버 오류' });
  }
})

// 비밀번호 분실 지원
router.get('/forget-pw', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: '이메일을 입력해주세요' });

  try {

  } catch (err) {
    console.error('아이디 찾기 오류', err);
    return res.status(500).json({ error: '서버 오류' });
  }
})

module.exports = router;