// src/passport/localStrategy.js
// 수정 후 전체 코드
const LocalStrategy = require('passport-local').Strategy;
const { getUser, saveRefreshToken } = require('../DB');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

module.exports = {
  strategy: (passport) => {
    passport.use(new LocalStrategy({
      usernameField: 'id',
      passwordField: 'password',
      passReqToCallback: true,
    }, async (req, id, password, done) => {
      try {
        
        if (!id || !password) {
          return done(null, false, { message: '아이디와 비밀번호를 입력해주세요' });
        }

        const user = await getUser('local', id);
        if (!user) {
          return req.res.status(401).json({ error: '가입되지 않은 계정입니다' });
        }

        // 데이터베이스 password 필드 검증
        if (!user.password || typeof user.password !== 'string') {
          console.error('Invalid password hash in database for user:', id);
          return done(null, false, { message: '계정 정보에 오류가 있습니다' });
        }

        // bcrypt 비교 전 타입 검증
        if (typeof password !== 'string') {
          return done(null, false, { message: '잘못된 비밀번호 형식입니다' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
          return done(null, false, { message: '비밀번호가 일치하지 않습니다' });
        }

        // JWT 발급
        return done(null, {
          provider: 'local',
          subject_id: user.subject_id,
          email: user.email,
          loginSuccess: true

        });
      } catch (error) {
         console.error('Local strategy error:', error);
        return done(error);
      }
    }));
  }
};
