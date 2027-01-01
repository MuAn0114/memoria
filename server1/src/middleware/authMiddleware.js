// middleware/authMiddleware.js

const jwt = require('jsonwebtoken');

exports.verifyToken = (req, res, next) => {
  try {
    const token = req.headers.authorization.split(' ')[1];
    if (!token) {
      return res.status(403).json({ error: '인증 토큰이 없습니다.' });
    }
    const decodedToken = jwt.verify(token, process.env.JWT_SECRET_KEY); // SECRET_KEY는 서버 환경변수로 관리
    req.user = { userId: decodedToken.subject_id }; // subject_id를 userId로 사용
    next();
  } catch (error) {
    return res.status(401).json({ error: '인증에 실패했습니다. 유효하지 않은 토큰입니다.' });
  }
};
