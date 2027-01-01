const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const jwt = require('jsonwebtoken');
const { integratedUpsertNote, getConnection, loadGroup, getGroupMembers, updateVoiceFilePath, getUserVoiceFilePath } = require('../memoria_server/src/DB'); // 경로 조정 필수
const { getAudioDuration } = require('./Services/AudioService'); // AudioService.js 경로에 맞게 조정
require('dotenv').config();

// --- 인증 미들웨어 ---
function authenticateToken(req, res, next) {
  const cookies = req.cookies || {};
  const providers = ['local', 'google', 'kakao', 'naver'];
  const tokens = providers.map(p => cookies[`accessToken_${p}`]).filter(Boolean);

  if (tokens.length === 0) {
    return res.status(401).json({ success: false, message: '토큰 없음' });
  }

  for (const token of tokens) {
    try {
      const payload = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
      req.user = payload;
      return next();
    } catch (_) { }
  }

  return res.status(403).json({ success: false, message: '토큰 인증 실패' });
}

// multer 설정
const storage = multer.diskStorage({
  destination: '/home/mcsc/memoria_STT/VoiceSample', // 저장 경로 반드시 존재 및 권한 확인
  filename: (req, file, cb) => {
    const filename = `${req.body.subject_id || 'unknown'}_${Date.now()}.wav`;
    cb(null, filename);
  }
});
const upload = multer({ storage });

// 음성 샘플 업로드
router.post('/voice-sample/upload', authenticateToken, upload.single('audio'), async (req, res) => {
  try {
    const subjectId = req.body.subject_id;
    if (!subjectId) {
      return res.status(400).json({ success: false, message: 'subject_id가 누락되었습니다' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: '오디오 파일이 업로드되지 않았습니다' });
    }

    // 1. 기존 저장된 음성파일 경로 조회(DB 함수 예: getUserVoiceFilePath)
    const userVoiceData = await getUserVoiceFilePath(subjectId);

    // 2. 기존 파일 있으면 삭제
    if (userVoiceData && userVoiceData.VoiceFilePath) {
      const existingFilePath = path.join('/home/mcsc/memoria_STT', userVoiceData.VoiceFilePath); // 절대경로 조정
      const fs = require('fs');
      if (fs.existsSync(existingFilePath)) {
        fs.unlinkSync(existingFilePath);
      }
    }

    // 3. 새 음성파일 경로. DB는 상대경로로 저장하므로 여기서도 상대경로로 맞춤
    const relativePath = path.join('VoiceSample', req.file.filename);

    // 4. DB 경로 업데이트 (기존 updateVoiceFilePath 함수 활용)
    await updateVoiceFilePath(subjectId, relativePath);

    res.json({ success: true, voicePath: relativePath });
  } catch (err) {
    console.error('음성샘플 업로드 및 DB 저장 중 오류:', err);
    res.status(500).json({ success: false, message: '서버 내부 오류가 발생했습니다' });
  }
});


router.get('/voice-sample/duration', authenticateToken, async (req, res) => {
  try {
    const subjectId = req.query.subject_id || req.user.subject_id;
    if (!subjectId) {
      return res.status(400).json({ success: false, message: 'subject_id가 필요합니다' });
    }

    // DB에서 VoiceFilePath 가져오기(getUserVoiceFilePath)
    const userData = await getUserVoiceFilePath(subjectId);
    if (!userData || !userData.VoiceFilePath) {
      return res.status(404).json({ success: false, message: '음성 파일 경로를 찾을 수 없습니다' });
    }

    const dbRelativePath = userData.VoiceFilePath; // 예: 'VoiceSample/xxx.wav'

    // 실제 파일이 저장된 서버 절대 경로 (환경에 맞게 수정)
    const VOICESAMPLE_BASE_PATH = '/home/mcsc/memoria_STT/VoiceSample';

    // 파일명만 추출
    const fileName = path.basename(dbRelativePath);

    // 절대 경로 생성
    const absoluteFilePath = path.join(VOICESAMPLE_BASE_PATH, fileName);

    // 파일 존재 여부 확인
    const fs = require('fs');
    if (!fs.existsSync(absoluteFilePath)) {
      return res.status(404).json({ success: false, message: '실제 음성 파일이 존재하지 않습니다', path: absoluteFilePath });
    }

    // AudioService의 getAudioDuration 함수 호출
    const duration = await getAudioDuration(absoluteFilePath);

    res.json({ success: true, duration });
  } catch (err) {
    console.error('음성 길이 조회 중 오류:', err);
    res.status(500).json({ success: false, message: '서버 내부 오류가 발생했습니다' });
  }



});


//#region  유효성 검사 헬퍼
function isValidPositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0;
}

  // #region 노트 관리 새버전
router.post('/newUpsert', authenticateToken, async (req, res) => {
  try {
    let { note_id, title, content, group_id } = req.body;
    const subject_id = req.user.subject_id;

    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 정수여야 합니다');
    }
    if (typeof content === 'undefined') {
      throw new Error('필수 패러미터 누락');
    }
    if (!isValidPositiveInt(note_id) && (note_id !== -2)) {
      throw new Error(`note_id값이 잘못되었습니다   note_id: ${note_id}`);
    }

    const result = await integratedUpsertNote({ subject_id, note_id, title, content, group_id })
    return res.json(result);
  } catch (err) {
    console.error(err);
    const customErrorMap = {
      '새 제목이 이미 존재':
        { statusCode: 400, errorMessage: `note_id값이 잘못되었습니다` },
      'group_id는 1 이상의 정수여야 합니다':
        { statusCode: 400, errorMessage: err.message },
      'note_id값이 잘못되었습니다':
        { statusCode: 400, errmEssage: err.message }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/newUpsert', customErrorMap);

    res.status(statusCode).json({ success: false, error: errorMessage });
  }
});

module.exports = router;
