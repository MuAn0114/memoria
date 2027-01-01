//src/passport/kakaoStrategy.js
require('dotenv').config();
const isProduction = process.env.NODE_ENV === 'production';
const KakaoStrategy = require('passport-kakao').Strategy;
const { getUser, createUser, updateUser, fetchImageBuffer, saveRefreshToken } = require('../DB');
const jwt = require('jsonwebtoken');


module.exports = {
  strategy: (passport) => {
    passport.use(new KakaoStrategy({
      clientID: process.env.KAKAO_RESTAPI_KEY,
      callbackURL: '/auth/kakao/callback',
      passReqToCallback: true,
    }, async (req, accessToken, refreshToken, profile, done) => {
      try {
        const kakaoAccount = profile._json?.kakao_account || {};
        const email = kakaoAccount.email || null;
        const nickname = kakaoAccount.profile?.nickname || profile.username;
        const profileImageUrl = kakaoAccount.profile?.profile_image_url || null;

        let user = await getUser('kakao', profile.id);

        if (!user) {
          const imageBuffer = profileImageUrl
            ? await fetchImageBuffer(profileImageUrl)
            : null;
          user = await createUser({
            provider: 'kakao',
            subject_id: profile.id,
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
          { provider: 'kakao', subject_id: profile.id },
          process.env.ACCESS_TOKEN_SECRET,
          { expiresIn: '15m' }
        );
        const jwtRefresh = jwt.sign(
          { provider: 'kakao', subject_id: profile.id },
          process.env.REFRESH_TOKEN_SECRET,
          { expiresIn: '7d' }
        );

        await saveRefreshToken('kakao', profile.id, jwtRefresh);

        const provider = 'kakao';

        req.res.cookie(`accessToken_${provider}`, jwtAccess, {
          domain: '.memoriatest.kro.kr',
          httpOnly: true,
          secure: true,
          sameSite: 'None',
          path: '/',
          maxAge: 15 * 60 * 1000
        });

        req.res.cookie(`refreshToken_${provider}`, jwtRefresh, {
          domain: '.memoriatest.kro.kr',
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'None', // 명시적 None 설정
          maxAge: 7 * 24 * 60 * 60 * 1000
        });


        return done(null, { // done 호출 위치 수정
          provider: 'kakao',
          subject_id: profile.id,
          loginSuccess: true
        });
      } catch (err) {
        console.error('카카오 전략 오류:', err);
        return done(err)
      }
    }))
  }
};
