// controllers/groupController.js

const db = require('../DB.js'); // db.js 모듈 import (이전에 제공해주신 코드)

exports.checkPermission = async (req, res) => {
  try {
    const { roomId } = req.params; // URL에서 roomId 추출
    const userId = req.user.userId; // 인증 미들웨어에서 넘어온 subject_id (userId)

    if (!roomId || !userId) {
      return res.status(400).json({ error: '필수 정보가 누락되었습니다.' });
    }

    // 이전에 제공해주신 db.js의 getPermission 함수를 사용
    const permission = await db.getPermission(roomId, userId);

    if (permission === null) {
      // 해당 그룹에 멤버로 등록되어 있지 않거나 권한 정보가 없는 경우
      return res.status(200).json({ permission: -1, message: '그룹 멤버가 아니거나 권한 정보가 없습니다.' }); // -1 등 적절한 값으로 처리
    }
    
    // 조회된 permission 값을 프론트엔드에 응답
    res.status(200).json({ permission: permission });

  } catch (error) {
    console.error("서버에서 권한 확인 중 오류 발생:", error);
    res.status(500).json({ error: '서버 내부 오류가 발생했습니다.' });
  }
};
