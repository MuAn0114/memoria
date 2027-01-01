//src/passport/googleStrategy.js
require('dotenv').config();
const isProduction = process.env.NODE_ENV === 'production';
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { getUser, createUser, updateUser, fetchImageBuffer, saveRefreshToken } = require('../DB');
const jwt = require('jsonwebtoken');


module.exports = {
  strategy: (passport) => {
    const provider = 'google';
    passport.use(new GoogleStrategy({
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: '/auth/google/callback',
      passReqToCallback: true,
    }, async (req, accessToken, refreshToken, params, profile, done) => {

      const email = profile.emails[0]?.value || null;
      const nickname = profile.displayName;
      const profileImageUrl = profile.photos[0]?.value || null;

      let user = await getUser('google', profile.id);

      if (!user) {
        const imageBuffer = profileImageUrl
          ? await fetchImageBuffer(profileImageUrl)
          : null;
        user = await createUser({
          provider: 'google',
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

      const jwtAccess = jwt.sign(
        { provider: 'google', subject_id: profile.id },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: '15m' }
      );
      const jwtRefresh = jwt.sign(
        { provider: 'google', subject_id: profile.id },
        process.env.REFRESH_TOKEN_SECRET,
        { expiresIn: '7d' }
      );

      const { saveRefreshToken } = require('../DB')
      await saveRefreshToken('google', profile.id, jwtRefresh);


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
        httpOnly: true,
        secure: true,
        sameSite: 'None',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
      return done(null, {
        provider: 'google',
        subject_id: profile.id,
        loginSuccess: true
      });
    }));
  }
};
