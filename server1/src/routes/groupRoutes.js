// routes/groupRoutes.js (또는 비슷한 라우팅 파일)

const express = require('express');
const router = express.Router();
const groupController = require('../controllers/groupController'); // 컨트롤러 import
const authMiddleware = require('../middleware/authMiddleware'); // 인증 미들웨어 import

// '/api/groups/:roomId/permission' 엔드포인트 추가
router.get(
  '/:roomId/permission',
  authMiddleware.verifyToken, // 토큰 유효성 검사 및 subject_id 추출
  groupController.checkPermission // 실제 권한 로직 실행
);

module.exports = router;
