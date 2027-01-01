//src/routes/api.js


//#region 전역 및 헬퍼
const express = require('express');
const router = express.Router();

const multer = require('multer'); // 프로필 이미지 업로드용
const upload = multer();

const bcrypt = require('bcrypt');

const jwt = require('jsonwebtoken');
const { getConnection,
  getUser, updateProfileImage, changePassword, changeName, SearchName, //유저 POST
  loadGroup, loadGroupData, getContent, // 노트/그룹 GET
  upsertNote, integratedUpsertNote, manageLinks, deleteNote, updateNoteTitle, //노트 POST
  createGroup, deleteGroup, // 그룹 POST
  inviteMember, kickMember, authorizeMember, loadMembers, getGroupMembers // 그룹원 POST
} = require('../DB');
//#endregion


// #region  토큰 검사 헬퍼
function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers['authorization'];
    const tokens = [];

    // 1. Authorization 헤더의 Bearer 토큰 처리
    if (authHeader?.startsWith('Bearer ')) {
      tokens.push(authHeader.split(' ')[1]);
    }

    // 2. 쿠키에 있는 모든 accessToken_* 수집
    ['local', 'google', 'kakao', 'naver'].forEach(provider => {
      const cookie_token = req.cookies[`accessToken_${provider}`];
      if (cookie_token) tokens.push(cookie_token);
    });

    if (tokens.length === 0) {
      return res.status(401).json({
        success: false,
        message: '인증 토큰이 제공되지 않았습니다' // 오류 메시지 통일
      });
    }

    let payload = null;
    for (const token of tokens) {
      try {
        payload = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
        break; // 유효한 토큰을 찾으면 반복 종료
      } catch (err) {
        // 토큰 검증 실패 (만료, 변조 등)
        console.warn('authenticateToken: 토큰 검증 실패:', err.message);
      }
    }

    if (!payload) {
      return res.status(403).json({
        success: false,
        message: '제공된 액세스 토큰이 유효하지 않거나 만료되었습니다' // 오류 메시지 통일
      });
    }

    req.user = payload; // req.user에 페이로드 저장
    next();
  } catch (err) {
    console.error('authenticateToken ERROR:', err.message); // 내부 서버 오류
    res.status(500).json({
      success: false,
      message: '인증 처리 중 서버 오류가 발생했습니다' // 오류 메시지 통일
    });
  }
}


//#region  유효성 검사 헬퍼
function isValidPositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0;
}


//#region 예외 처리 헬퍼
function handleException(err, errSource, customMap = {}) {
  try {

    if (err?.err) {
      console.log('err.err발견...');
      console.error('err.err발견...');
      err = err.err;
    }

    for (const [key, { statusCode, errorMessage }] of Object.entries(customMap)) {
      if (err.message.includes(key)) {
        return { statusCode, errorMessage };
      }
    }

    if (err.message.includes('필수 패러미터 누락')) {
      return { statusCode: 400, errorMessage: ` ${errSource} ERROR: 필수 패러미터가 누락되었습니다 ` };
    } else if (err.message.includes('데이터베이스 연결')) {
      return {
        statusCode: 503,
        errorMessage: ` ${errSource} ERROR: 서비스를 일시적으로 사용할 수 없습니다 `
      };
    } else if (err.message.includes('연결 시간 초과')) {
      return {
        statusCode: 408,
        errorMessage: ` ${errSource} ERROR: 요청 시간이 초과되었습니다 `
      }
    } else if (err.message.includes('접근 권한')) {
      return {
        statusCode: 403,
        errorMessage: ` ${errSource}E RROR: 데이터베이스 접근 권한이 없습니다 `
      }
    } else if (err.message.includes('스키마 오류') || err.message.includes('SQL 문법')) {
      return {
        statusCode: 410,
        errorMessage: ` ${errSource} ERROR: 요청된 리소스의 테이블이 영구적으로 제거되었습니다 `
      };
    }
    return { statusCode: 500, errorMessage: ` ${errSource}: 서버 내부 오류 : ${err.message}` };
  } catch (e) {
    return { statusCode: 500, errorMessage: `${errSource}: 알 수 없는 오류: ${e.message || e}` };
  }
}


// #region /token-info 토큰 정보 조회
router.get('/token-info', authenticateToken, (req, res) => {
  try {
    const { provider, subject_id, exp } = req.user;
    const currentTime = Math.floor(Date.now() / 1000);
    const remainingTime = exp - currentTime;

    return res.json({
      success: true,
      data: { // 데이터는 data 필드 안에
        provider,
        subject_id,
        remainingTime: Math.max(0, remainingTime),
        isValid: remainingTime > 0
      }
    });
  } catch (err) {
    console.error('/api/token-info ERROR:', err.message);
    const { statusCode, errorMessage } = handleException(err, '/api/token-info');
    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});



// #region /user 유저 정보 조회
router.get('/user', authenticateToken, async (req, res) => {
  try {
    const user = await getUser(req.user.provider, req.user.subject_id); // DB에서 유효성 검사

    if (!user) { // 유저를 찾지 못함
      return res.status(404).json({
        success: false,
        message: '사용자 정보를 찾을 수 없습니다'
      });
    }

    res.json({ // DB에 있으면 사용자 정보 반환
      success: true,
      data: {
        subject_id: user.subject_id,
        provider: user.provider,
        nickname: user.nickname,
        email: user.email,
        profileImageUrl: user.profileImageUrl // 프로필 이미지 URL 추가 (만약 문자열 URL이 있다면)
      }
    });
  } catch (err) {
    console.error('/api/user ERROR:', err.message);

    const { statusCode, errorMessage } = handleException(err, '/api/user');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});



// #region  프사 업로드
router.post('/uploadImage', authenticateToken, upload.single('profileImage'), async (req, res) => {
  try {
    const fileBuffer = req.file?.buffer;
    if (!fileBuffer) {
      return res.status(400).json({ success: false, message: "프로필 이미지 파일이 누락되었습니다" });
    }
    await updateProfileImage(fileBuffer, req.user.subject_id);

    res.json({
      success: true,
      message: '프로필 이미지가 성공적으로 변경되었습니다'
    });
  } catch (err) {
    console.error('/api/uploadImage Error :', err.message);

    const { statusCode, errorMessage } = handleException(err, '/api/uploadImage');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});



// #region  프사 찾기
router.get('/user/profile-image', authenticateToken, async (req, res) => {
  try {
    const user = await getUser(req.user.provider, req.user.subject_id); // DB에서 유효성 검사

    if (!user || !user.profileImage) {
      return res.status(404).json({
        success: false,
        message: '프로필 이미지를 찾을 수 없습니다'
      });
    }

    res.set({
      'Content-Type': 'image/jpeg', // 이미지 타입은 DB 저장 시 결정된 타입을 따르는 것이 더 정확함 (예: image/png)
      'Content-Length': user.profileImage.length
    });
    res.send(user.profileImage);

  } catch (err) {
    console.error('/api/user/profile-image ERROR:', err.message);
    const { statusCode, errorMessage } = handleException(err, '/api/user/profile-image');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});
//#endregion

//#region 비밀번호 확인
router.post('/user/check-password', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const password = req.body.password;
    const provider = req.user.provider;

    if (!subject_id || !password)
      throw new Error('필수 패러미터 누락');

    if (provider !== 'local')
      throw new Error("비밀번호 변경 대상이 아닙니다");


    const user = await getUser('local', subject_id);
    const isMatch = await bcrypt.compare(password, user.password);

    if (isMatch) {
      res.json({ success: true });
    }
    else
      throw new Error("잘못된 비밀번호 입니다");
  } catch (err) {
    const customErrorMap = {
      "비밀번호 변경 대상이 아닙니다":
        { statusCode: 400, errorMessage: err.message },
      "잘못된 비밀번호 입니다":
        { statusCode: 403, errorMessage: err.message }
    }

    const { statusCode, errorMessage } = handleException(err, '/api/check-password', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});


//#region 비밀번호 변경
router.post('/user/change-password', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const provider = req.user.provider;
    const password = req.body.password;

    if (!subject_id || !password)
      throw new Error("패러미터 누락");

    if (provider !== 'local') {
      return res.status(400).json({
        success: false,
        message: "비밀번호 변경 대상이 아닙니다"
      })
    }

    await changePassword(subject_id, password);

    res.json({
      success: true,
      message: '비밀번호를 성공적으로 변경했습니다'
    });

  } catch (err) {

    const customErrorMap = {
      "비밀번호 변경 대상이 아닙니다":
        { statusCode: 400, errorMessage: err.message }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/user/change-password', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

//#region 이름 변경
router.post('/user/change-name', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const { name } = req.body;

    if (!subject_id || !name)
      throw new Error('필수 패러미터 누락');

    const result = await changeName(subject_id, name);
    if (result.affectedRows === 1)
      res.json({
        success: true,
        message: `닉네임을 ${name}으로 변경했습니다`
      });
  }
  catch (err) {
    const { statusCode, errorMessage } = handleException(err, '/api/user/change-name');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
})

//#region 유저 이름 검색

router.get('/user/search-name', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const { name } = req.body;

    if (!subject_id || !name || name.trim().length === 0)
      throw new Error('필수 패러미터 누락');

    const result = await SearchName(name)

    res.json({ success: true, data: result });
  } catch (err) {
    const { statusCode, errorMessage } = handleException(err, '/api/user/search-name');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});










//#region ··메모/링크 관리··





// #region  그룹 목록 로드
router.get('/groups', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;

    if (!subject_id) {
      return res.status(400).json({ success: false, message: "사용자 ID가 누락되었습니다" });
    }

    const groups = await loadGroup(subject_id); // 그룹 목록 로드
    // loadGroup에서 그룹을 못 찾으면 에러를 던지므로, 여기서는 그냥 성공 응답
    res.json({ success: true, data: groups });

  } catch (err) {
    console.error("/api/groups ERROR:", err.message);
    const customErrorMap = {
      '그룹을 찾지 못했습니다': {
        statusCode: 404,
        errorMessage: err.message
      }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/groups', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});


// #region  특정 그룹의 노트 제목 및 링크 정보 로드
router.get('/notes', authenticateToken, async (req, res) => {
  try {
    const group_id = req.query.group_id;

    if (!isValidPositiveInt(group_id)) {
      return res.status(400).json({ success: false, message: 'group_id는 1 이상의 유효한 정수여야 합니다' });
    }

    const groupData = await loadGroupData(Number(group_id)); // group_id를 숫자로 변환
    res.json({ success: true, data: groupData }); // titles와 links를 포함하는 객체 반환

  } catch (err) {
    console.error('/api/notes ERROR:', err.message);

    const { statusCode, errorMessage } = handleException(err, '/api/notes');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});


// #region 노트 내용 로드
router.get('/content', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const note_id = req.query.note_id; // 쿼리 파라미터로 받음

    if (!isValidPositiveInt(note_id)) {
      return res.status(400).json({ success: false, message: 'note_id는 1 이상의 유효한 정수여야 합니다' });
    }

    const contentData = await getContent(Number(note_id), subject_id); // note_id를 숫자로 변환
    if (!contentData) { // 권한이 없거나 노트가 없는 경우
      return res.status(404).json({ success: false, message: '노트 내용을 찾을 수 없거나 접근 권한이 없습니다' });
    }
    res.json({ success: true, data: contentData }); // content와 title을 포함하는 객체 반환

  } catch (err) {
    console.error('/api/content ERROR:', err.message);

    const customErrorMaps = {
      '사용자가 해당 노트에 접근할 권한이 없습니다':
      {
        statusCode: 403,
        errorMessage: err.message
      }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/content', customErrorMaps);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region  dst 추출 헬퍼 함수
function extractDstLinks(content) {
  const regex = /\[\[(.*?)\]\]/g;
  const matches = [];
  let match;

  while ((match = regex.exec(content)) !== null) {
    matches.push(match[1]); // 캡처 그룹 추출
  }
  return matches;
}

// #region 노트 관리 (노트 생성/업데이트 및 링크 관리)
router.post('/upsert', authenticateToken, async (req, res) => {
  let conn;
  try {
    let { note_id, title, content, group_id } = req.body;

    const subject_id = req.user.subject_id;



    //입력값 유효성 확인
    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 정수여야 합니다');
    }
    if (typeof content === 'undefined') {
      throw new Error(' 필수 패러미터 누락');
    }

    conn = await getConnection();
    await conn.query("START TRANSACTION");

    // ✨ 1. 실제 note_id를 담을 변수 선언
    let finalNoteId;
    let result;

    if (isValidPositiveInt(note_id)) {
      // --- 기존 노트 업데이트 ---
      result = await updateNoteTitle({ conn, note_id: Number(note_id), title, content, group_id: Number(group_id) });
      finalNoteId = Number(note_id);
    } else {
      // --- 새로운 노트 생성 ---
      result = await upsertNote({ conn, subject_id, title, content, group_id: Number(group_id) });

      // ✨ 2. 핵심: DB가 생성한 새 ID를 finalNoteId 변수에 저장
      //    (DB 모듈의 upsertNote가 { success: true, insertId: ... } 를 반환해야 함)
      finalNoteId = result.insertId;
    }

    // 링크 자동 관리 
    // #region !!버그!! 있음 (노트에 링크가있다가 링크가 모두 없어지면 링크 업데이트가 안됨)
    const dstTitles = extractDstLinks(content || '');
    if (dstTitles.length >= 0) {
      // ✨ 3. 핵심: 실제 ID가 담긴 finalNoteId 변수를 전달
      const linkResult = await manageLinks(conn, group_id, finalNoteId, dstTitles);
      if (result) {
        result.linkChanges = linkResult;
      }
    }

    if (!result || !result.success) {
      await conn.query("ROLLBACK");
      return res.status(500).json(result || { success: false, message: '노트 저장 중 알 수 없는 오류' });
    }

    // ✨ 4. 프론트로 insertId를 포함한 결과를 반환해야 함
    await conn.query("COMMIT");
    res.json(result);

  } catch (err) {
    if (conn) await conn.query("ROLLBACK");
    console.error(err);

    const customErrorMap = {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errormessage: err.message },

      '새 제목이 이미 존재':
        { statusCode: 400, errorMessage: err.message }
    }

    const { statusCode, errorMessage } = handleException(err, '/api/upsert', customErrorMap);
    res.status(statusCode).json({ success: false, message: errorMessage });


  } finally {
    if (conn) conn.release();
  }
});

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

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region  노트 삭제
router.post('/delnote', authenticateToken, async (req, res) => {
  try {
    const { note_id, group_id } = req.body;

    if (!isValidPositiveInt(note_id)) {
      throw new Error('note_id는 1 이상의 유효한 정수여야 합니다');
    }
    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 유효한 정수여야 합니다');
    }

    const subject_id = req.user.subject_id;
    const result = await deleteNote({ note_id: Number(note_id), group_id: Number(group_id), subject_id });

    // deleteNote 함수가 affectedRows를 반환하므로, 이를 바탕으로 성공 메시지 구성
    res.status(200).json({
      success: true,
      message: `노트가 성공적으로 삭제되었습니다 (영향 받은 행: ${result.affectedRows})`
    });
  } catch (err) {
    console.error('/api/delnote ERROR:', err.message);

    const customErrorMap =
    {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errorMessage: err.message },
      'note_id는 1 이상의 유효한 정수':
        { statusCode: 400, errorMessage: err.message },
      '멤버가 아닙니다':
        { statusCode: 403, errorMessage: '해당 그룹의 멤버가 아니거나 접근 권한이 없습니다' },
      '삭제 권한이 없습니다':
        { statusCode: 403, errorMessage: '노트를 삭제할 권한이 없습니다' },
      '삭제할 노트를 찾지 못했습니다':
        { statusCode: 404, errorMessage: '삭제할 노트를 찾을 수 없습니다' }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/delnote', customErrorMap);
    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

//#region 그룹 생성
router.post('/group', authenticateToken, async (req, res) => {
  try {
    const subject_id = req.user.subject_id;
    const group_name = req.body.group_name;

    if (!group_name || typeof group_name !== 'string' || group_name.trim() === '') {
      throw new Error('그룹 이름이 누락되었거나 유효하지 않습니다');
    }

    const result = await createGroup(subject_id, group_name.trim()); // trim으로 공백 제거

    res.json({
      success: true,
      message: `그룹 "${group_name.trim()}"이(가) 성공적으로 생성되었습니다`,
      groupId: Number(result.group_id) // 생성된 그룹 ID 반환
    });
  } catch (err) {
    console.error('/api/group ERROR:', err.message);

    const customErrorMap = {
      '그룹 이름이 누락되었거나 ':
        { statusCode: 400, errorMessage: err.message },
      '그룹 생성에 실패했습니다':
        { statusCode: 500, errorMessage: '데이터베이스에 그룹을 생성하는 데 실패했습니다' }
    }

    const { statusCode, errorMessage } = handleException(err, '/group', customErrorMap);
    res.status(statusCode).json({ success: false, message: errorMessage });
    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region  그룹 삭제
router.post('/delgroup', authenticateToken, async (req, res) => {
  try {
    const sender = req.user.subject_id;
    const { group_id } = req.body;

    if (!sender) { // authenticateToken에서 이미 처리되지만 안전을 위해
      throw new Error('인증된 사용자 ID가 누락되었습니다');
    }
    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 유효한 정수여야 합니다');
    }

    await deleteGroup(sender, Number(group_id)); // group_id를 숫자로 변환

    res.json({
      success: true,
      message: `그룹이 성공적으로 삭제되었습니다`
    });
  } catch (err) {
    console.error('/api/delgroup ERROR:', err.message);

    const customErrorMap = {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errormessage: err.message },

      '인증된 사용자 ID가 누락':
        { statusCode: 401, errorMessage: err.message },

      '호스트 권한 없음!':
        { statusCode: 403, errorMessage: '그룹을 삭제할 호스트 권한이 없습니다' },

      '삭제할 그룹이 존재하지 않습니다':
        { statusCode: 404, errorMessage: '삭제할 그룹을 찾을 수 없습니다' }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/delgroup', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region 그룹 멤버 로드
router.post('/groupmember', authenticateToken, async (req, res) => {
  try {
    const { group_id } = req.body;

    if (!isValidPositiveInt(group_id))
      throw new Error('필수 패러미터 누락');
    const members = await loadMembers(group_id);

    return res.json({
      success: true,
      data: { members }
    })
  } catch (err) {
    const { statusCode, errorMessage } = handleException(err, '/api/groupmember');

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});






// #region  멤버 초대
router.post('/invite', authenticateToken, async (req, res) => {
  try {
    const sender = req.user.subject_id;
    const { recipient, group_id, permission } = req.body;


    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 유효한 정수여야 합니다');
    }
    if (!recipient || typeof recipient !== 'string' || recipient.trim() === '') {
      throw new Error('초대할 사용자 ID (recipient)가 누락되었습니다');
    }
    if (![0, 1, 2, 3].includes(Number(permission))) { // 0:host, 1:manager, 2:editor, 3:viewer
      throw new Error(`유효하지 않은 초대 권한 값입니다   입력된 권한 값 : ${Number(permission)}`);
    }
    if (Number(permission) === 0) { // 호스트 권한으로 초대는 불가능
      throw new Error('호스트 권한으로 초대할 수 없습니다');
    }

    const result = await inviteMember(sender, recipient.trim(), Number(group_id), Number(permission));

    res.json({ success: true, message: result.message }); // inviteMember에서 success와 message를 반환함

  } catch (err) {
    console.error('/api/invite ERROR:', err.message);

    const customErrorMap = {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errormessage: err.message },
      '초대할 사용자 ID (recipient)가 누락':
        { statusCode: 400, errormessage: err.message },
      '유효하지 않은 초대 권한 값':
        { statusCode: 400, errormessage: err.message },
      '사용자 ID (recipient)가 누락되었습니다':
        { statusCode: 400, errorMessage: err.message },

      '호스트 권한으로 초대':
        { statusCode: 403, errormessage: err.message },
      '자신과 같거나 높은 등급으로 초대할 수 없습니다':
        { statusCode: 403, errorMessage: err.message },
      '이미 그룹에 있는 사용자':
        { statusCode: 403, errorMessage: err.message },
      '초대 권한이 없거나':
        { statusCode: 403, errorMessage: '그룹 초대 권한이 없거나, 그룹에 없는 사용자입니다' },
      '그룹에 포함되지 않는 사용자':
        { statusCode: 403, errorMessage: '그룹 초대 권한이 없거나, 그룹에 없는 사용자입니다' },

      '이미 그룹에 참여중인':
        { statusCode: 409, errorMessage: err.message }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/invite', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region   멤버 추방
router.post('/kick', authenticateToken, async (req, res) => {
  try {
    const sender = req.user.subject_id;
    const { recipient, group_id } = req.body;

    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 유효한 정수여야 합니다');
    }
    if (!recipient || typeof recipient !== 'string' || recipient.trim() === '') {
      throw new Error('추방할 사용자 ID (recipient)가 누락되었습니다');
    }
    if (sender === recipient) {
      throw new Error('자기 자신을 추방할 수 없습니다');
    }

    const result = await kickMember(sender, recipient.trim(), Number(group_id));

    res.json({ success: true, message: result.message }); // kickMember에서 success와 message 반환

  } catch (err) {
    console.error('/api/kick ERROR :', err.message);
    const customErrorMap =
    {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errormessage: err.message },
      '추방할 사용자 ID (recipient)가 누락':
        { statusCode: 400, errormessage: err.message },
      '자기 자신을 추방':
        { statusCode: 400, errormessage: err.message },
      '사용자를 해당 그룹에서 찾을 수 없습니다':
        { statusCode: 400, errorMessage: err.message },
      '사용자의 등급 수정 권한이 없습니다':
        { statusCode: 400, errorMessage: err.message },
      '추방 대상이 없거나, 그룹에 포함되지 않습니다':
        { statusCode: 404, errorMessage: err.message },
      '같거나 높은 등급의 대상':
        { statusCode: 403, errorMessage: err.message }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/kick', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});

// #region 멤버 권한 수정
router.post('/authorize', authenticateToken, async (req, res) => {
  try {
    const sender = req.user.subject_id;
    const { recipient, permission, group_id } = req.body;


    if (!isValidPositiveInt(group_id)) {
      throw new Error('group_id는 1 이상의 유효한 정수여야 합니다');
    }
    if (!recipient || typeof recipient !== 'string' || recipient.trim() === '') {
      throw new Error('권한을 변경 대상이 누락되었습니다');
    }
    if (![0, 1, 2, 3].includes(Number(permission))) {
      throw new Error(`유효하지 않은 권한 값입니다 입력된 권한 값 : ${Number(permission)}`);
    }
    if (sender === recipient) {
      throw new Error('자기 자신의 권한을 수정할 수 없습니다');
    }
    if (Number(permission) === 0) { // 호스트 권한으로 변경은 불가능 (오직 그룹 생성자만 0)
      throw new Error('다른 사용자에게 호스트 권한을 부여할 수 없습니다');
    }

    const result = await authorizeMember(sender, recipient.trim(), Number(permission), Number(group_id));

    res.json({ success: true, message: result.message }); // authorizeMember에서 success와 message 반환

  } catch (err) {
    console.error('/api/authorize ERROR :', err.message);

    const customErrorMap = {
      'group_id는 1 이상의 유효한 정수':
        { statusCode: 400, errormessage: err.message },
      '권한을 변경할 사용자 ID (recipient)가 누락':
        { statusCode: 400, errormessage: err.message },
      '유효하지 않은 권한 값':
        { statusCode: 400, errormessage: err.message },
      '자기 자신의 권한을 수정':
        { statusCode: 400, errorMessage: err.message },
      '등급 조정 권한이 없습니다':
        { statusCode: 403, errorMessage: err.message },
      '다른 사용자에게 호스트 권한을 부여':
        { statusCode: 403, errorMessage: err.message },
      '사용자를 해당 그룹에서 찾을 수 없습니다':
        { statusCode: 404, errorMessage: err.message },
      '대상을 그룹에서 찾을 수 없습니다':
        { statusCode: 404, errorMessage: err.message },
      '자신과 같거나 높은 등급의 대상':
        { statusCode: 400, errorMessage: err.message },
      '같은 등급으로 변경':
        { statusCode: 400, errorMessage: err.message },
      '사용자의 등급 수정 권한이 없습니다':
        { statusCode: 400, errorMessage: err.message },
      '권한 수정에 실패':
        { statusCode: 500, errorMessage: err.message }
    }
    const { statusCode, errorMessage } = handleException(err, '/api/authorize', customErrorMap);

    res.status(statusCode).json({ success: false, message: errorMessage });
  }
});
//#endregion

// 그룹 멤버 목록 조회.
router.get('/groups/members', authenticateToken, async (req, res) => {
  try {
    const groupId = req.query.group_id;
    if (!isValidPositiveInt(groupId)) {
      return res.status(400).json({ success: false, message: '유효한 groupId 필요' });
    }
    const members = await getGroupMembers(groupId); // { subject_id, name, VoiceFilePath }
    res.json({ success: true, members });
  } catch (err) {
    res.status(500).json({ success: false, message: '멤버 조회 실패' });
  }
});

module.exports = router;