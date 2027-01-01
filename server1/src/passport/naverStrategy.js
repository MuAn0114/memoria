// src/passport/naverStrategy.js
require('dotenv').config();
const isProduction = process.env.NODE_ENV === 'production';
const NaverStrategy = require('passport-naver').Strategy;
const { getUser, createUser, updateUser, fetchImageBuffer, saveRefreshToken } = require('../DB');
const jwt = require('jsonwebtoken');


module.exports = {
  strategy: (passport) => {
    passport.use(new NaverStrategy({
      clientID: process.env.NAVER_CLIENT_ID,
      clientSecret: process.env.NAVER_CLIENT_SECRET,
      callbackURL: '/auth/naver/callback',
      passReqToCallback: true,
    }, async (req, accessToken, refreshToken, profile, done) => {
      try {

        const naverProfile = profile._json;
        const email = naverProfile.email || null;
        const nickname = naverProfile.nickname || null;
        const profileImageUrl = naverProfile.profile_image || null;

        let user = await getUser('naver', naverProfile.id);

        if (!user) {
          const imageBuffer = profileImageUrl
            ? await fetchImageBuffer(profileImageUrl)
            : null;
          user = await createUser({
            provider: 'naver',
            subject_id: naverProfile.id,
            email,
            nickname,
            profileImage: imageBuffer
          });
        } else {
          const updates = {};
          if (user.email !== email) updates.email = email;
          if (user.name !== nickname) updates.name = nickname;
          if (profileImageUrl) {
            updates.picture = await fetchImageBuffer(profileImageUrl);
          }
          if (Object.keys(updates).length > 0) {
            await updateUser(user.provider, user.subject_id, updates);
          }
        }

        // JWT 발급
        const jwtAccess = jwt.sign(
          { provider: 'naver', subject_id: naverProfile.id },
          process.env.ACCESS_TOKEN_SECRET,
          { expiresIn: '15m' }
        );
        const jwtRefresh = jwt.sign(
          { provider: 'naver', subject_id: naverProfile.id },
          process.env.REFRESH_TOKEN_SECRET,
          { expiresIn: '7d' }
        );

        await saveRefreshToken('naver', naverProfile.id, jwtRefresh);



        const provider = 'naver';

        req.res.cookie(`accessToken_${provider}`, jwtAccess, {
          domain: '.memoriatest.kro.kr',
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'None',
          maxAge: 15 * 60 * 1000
        });

        req.res.cookie(`refreshToken_${provider}`, jwtRefresh, {
          domain: '.memoriatest.kro.kr',
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'None',
          maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return done(null, {
          provider: 'naver',
          subject_id: naverProfile.id,
          loginSuccess: true
        });
      } catch (error) {
        console.error('네이버 전략 오류:', error);
        return done(error);
      }
    }));
  }
};
