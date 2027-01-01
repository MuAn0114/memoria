// src/DB.js

//#region 정적 변수 

require('dotenv').config();
const mariadb = require('mariadb'); // MariaDB 연결용
const axios = require('axios'); // 이미지 다운로드용
const bcrypt = require('bcrypt'); // 비밀번호 암호화용
const sharp = require('sharp');
const saltRounds = process.env.SALT_ROUNDS;

//#region MariaDB 설정
const pool = mariadb.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  connectionLimit: process.env.DB_CONN_LIMIT,
  acquireTimeout: process.env.DB_ACQUIRE_TIMEOUT
});




//#region SQL 예외처리 모음
function checkSqlError(err) {
  if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
    throw new Error('데이터베이스 연결 실패');
  }

  // 연결 타임아웃 오류 처리
  if (err.code === 'ETIMEDOUT' || err.code === 'ER_CONNECTION_TIMEOUT') {
    throw new Error('데이터베이스 연결 시간 초과');
  }

  // 연결 끊김 오류 처리
  if (err.code === 'PROTOCOL_CONNECTION_LOST') {
    throw new Error('데이터베이스 연결이 끊어짐');
  }

  // 테이블/컬럼 존재하지 않음 오류 처리
  if (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR') {
    throw new Error('데이터베이스 스키마 오류');
  }
}



//#region 프사 이미지 유형 판별기

function getImageType(buffer) {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // JPEG 감지 (FF D8 FF)
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return 'jpeg';
  }

  // PNG 감지 (89 50 4E 47)
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
    return 'png';
  }

  // GIF87a 또는 GIF89a 감지
  if (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a') {
    return 'gif';
  }

  // WebP 감지 (RIFF...WEBP)
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }

  // SVG 감지 (XML 시작 또는 <svg)
  const start = buffer.toString('utf8', 0, 100).toLowerCase();
  if (start.includes('<svg') || start.includes('<?xml')) {
    return 'svg';
  }

  // TIFF 감지 (II* 또는 MM*)
  if ((buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2A && buffer[3] === 0x00) ||
    (buffer[0] === 0x4D && buffer[1] === 0x4D && buffer[2] === 0x00 && buffer[3] === 0x2A)) {
    return 'tiff';
  }

  // AVIF 감지 (ftyp...avif)
  if (buffer.toString('ascii', 4, 8) === 'ftyp' && buffer.toString('ascii', 8, 12) === 'avif') {
    return 'avif';
  }

  return null;
}



// #region 연결 가져오기
async function getConnection() {
  try {
    return await pool.getConnection();
  } catch (err) {
    console.error('getConnection ERROR:', err.message);
    throw err;
  }
}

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


//#endregion

//#region 계정 정보 불러오기
async function getUser(provider, subject_id) {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      'SELECT provider, subject_id, email, name AS nickname, picture AS profileImage, password, refreshToken, previousRefreshToken, tokenUpdatedAt FROM memoriaDB.user WHERE provider = ? AND subject_id = ?',
      [provider, subject_id]
    );
    const user = rows.length ? rows[0] : null;
    return user;
  } catch (err) {

    console.error('getUser ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}

async function getName(subject_id) {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      'SELECT name FROM memoriaDB.user WHERE subject_id = ?',
      [subject_id]
    );

    if (rows.length === 0)
      throw new Error(`${subject_id}의 이름을 찾는데 실패했습니다`);

    const user = rows[0];
    return user;
  } catch (err) {

    console.error('getUser ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}


//#region 계정 생성
async function createUser({
  provider, subject_id, email, nickname, profileImage, password }) {
  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");
    if (!provider || !subject_id || !email || !nickname)
      throw new Error('필요 패러미터 누락');

    // 1. 중복 회원가입 방지
    const double_check = await conn.query(
      'SELECT * FROM memoriaDB.user WHERE provider = ? AND subject_id = ?',
      [provider, subject_id]
    )
    if (double_check.length !== 0)
      throw new Error('이미 로컬 계정이 있습니다!');

    // 2. 계정 생성
    const result_user = await conn.query(
      'INSERT INTO memoriaDB.user (provider, subject_id, email, name, picture, password) VALUES (?, ?, ?, ?, ?, ?)',
      [provider, subject_id, email, nickname, profileImage, password]
    );
    if (!result_user || result_user.length === 0) throw new Error('신규 계정을 DB 등록 실패');

    //  3. 계정 기본 그룹 생성
    const result_group = await conn.query(
      'INSERT INTO memoriaDB.groups (name) VALUES (?)',
      [`${nickname}의 메모`]
    );
    if (!result_group || result_group.length === 0) throw new Error("신규 계정용 그룹 생성 실패");

    // 4. 계정 기본 그룹에 호스트 권한 부여 & 기본 노트 생성
    const group_id = result_group.insertId;

    const [result_note, result_auth] = await Promise.all([
      conn.query(
        'INSERT INTO memoriaDB.notes (title, content, subject_id, group_id) VALUES (?,?,?,?)',
        ['내가 쓰는 대로', `${process.env.DEFAULT_CONTENT}`, subject_id, group_id]
      ),
      conn.query(
        'INSERT INTO memoriaDB.group_member (group_id, subject_id, permission ) VALUES(?,?,?)',
        [group_id, subject_id, 0]
      )
    ]);
    if (!result_note || result_note.length === 0) throw new Error("신규 계정용 노트 생성 실패");
    if (!result_auth || result_auth.length === 0) throw new Error("기본 노트 권한 부여 실패");

    await conn.query("COMMIT");

    return {
      success: true,
      message: '회원가입에 성공하였습니다.'
    };
  } catch (err) {
    if (conn) conn.query('ROLLBACK');
    checkSqlError(err);
    throw err;
  }
  finally {
    if (conn) conn.release();
  }
}

//#region계정 정보 업데이트 TODO 이거 사용처 확인 후 삭제하기
async function updateUser(provider, subject_id, updates) {
  let conn;
  try {
    conn = await getConnection();

    const setClause = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = Object.values(updates);

    await conn.query(
      `UPDATE memoriaDB.user SET ${setClause} WHERE provider = ? AND subject_id = ?`,
      [...values, provider, subject_id]
    );


    return {
      success: true,
      message: 'updateUser 성공'
    };
  } catch (err) {
    console.error('updateUser ERROR:', err.message);
    checkSqlError(err);
    throw err;
  }
  finally {
    if (conn) conn.release();
  }
}

//#region계정 토큰 업데이트
async function saveRefreshToken(provider, subject_id, newToken, previousToken = null) {
  let conn;
  const now = new Date();
  const formatted = now.toISOString().slice(0, 19).replace('T', ' ');

  try {
    conn = await getConnection();
    await conn.query(
      'UPDATE memoriaDB.user SET refreshToken = ?, previousRefreshToken = ?, tokenUpdatedAt = ? WHERE provider = ? AND subject_id = ?',
      [newToken, previousToken, formatted, provider, subject_id]
    );
  } catch (err) {
    console.error('saveRefreshToken ERROR :', err.message)
    checkSqlError(err);
    throw err;
  }
  finally { if (conn) conn.release(); }
}

//#region 이미지 다운로드
async function fetchImageBuffer(url) {
  if (!url) return null;
  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 5000
    });
    const originalBuffer = Buffer.from(response.data);

    const imageType = getImageType(originalBuffer);
    let processedBuffer;

    // if (!['jpeg', 'jpg', 'png', 'webp', 'gif', 'svg', 'tiff', 'avif'].includes(imageType)) {
    //   throw new Error('지원되지 않는 이미지 형식입니다');
    // }

    switch (imageType) {
      case 'jpeg':
      case 'jpg':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })
          .toBuffer();
        break;

      case 'png':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .png({
            quality: 80,
            compressionLevel: 6,
            palette: true  // PNG 압축 최적화
          })
          .toBuffer();
        break;

      case 'webp':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .webp({ quality: 80 })
          .toBuffer();
        break;

      case 'gif':
        // GIF는 애니메이션이 있을 수 있으므로 첫 번째 프레임만 처리
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .png({ quality: 80 })  // GIF를 PNG로 변환
          .toBuffer();
        break;

      case 'svg':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .png({ quality: 80 })  // SVG를 PNG로 변환
          .toBuffer();
        break;

      case 'tiff':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })  // TIFF를 JPEG로 변환
          .toBuffer();
        break;

      case 'avif':
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .avif({ quality: 80 })
          .toBuffer();
        break;

      default:
        // 기본적으로 JPEG로 변환
        processedBuffer = await sharp(originalBuffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })
          .toBuffer();
    }

    return processedBuffer;
  } catch (err) {
    console.error('이미지 다운로드 실패:', err.message);
    checkSqlError(err);
    return null;
  }
}


// #region 프로필 사진 변경
async function updateProfileImage(buffer, subject_id) {
  let conn;
  if (!buffer || !subject_id) throw new Error('필수 패러미터 누락');
  try {
    conn = await getConnection();


    const imageType = getImageType(buffer);
    let processedBuffer;

    switch (imageType) {
      case 'jpeg':
      case 'jpg':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })
          .toBuffer();
        break;

      case 'png':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .png({
            quality: 80,
            compressionLevel: 6,
            palette: true  // PNG 압축 최적화
          })
          .toBuffer();
        break;

      case 'webp':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .webp({ quality: 80 })
          .toBuffer();
        break;

      case 'gif':
        // GIF는 애니메이션이 있을 수 있으므로 첫 번째 프레임만 처리
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .png({ quality: 80 })  // GIF를 PNG로 변환
          .toBuffer();
        break;

      case 'svg':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .png({ quality: 80 })  // SVG를 PNG로 변환
          .toBuffer();
        break;

      case 'tiff':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })  // TIFF를 JPEG로 변환
          .toBuffer();
        break;

      case 'avif':
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .avif({ quality: 80 })
          .toBuffer();
        break;

      default:
        // 기본적으로 JPEG로 변환
        processedBuffer = await sharp(buffer)
          .resize(256, 256)
          .jpeg({ quality: 80 })
          .toBuffer();
    }

    const result = await conn.query(
      'UPDATE memoriaDB.user SET picture = ? WHERE subject_id  = ?  ',
      [processedBuffer, subject_id]
    )

    if (result.affectedRows === 0) {
      throw new Error('프로필사진 변경 실패');
    }

  } catch (err) {
    console.error('uploadProfileImage ERROR :', err.message);
    checkSqlError(err);
    throw err
  }
  finally { if (conn) conn.release(); }
}

//#region 로컬 중복 가입 방지
async function checkEmailExists(email) {
  let conn;
  try {
    conn = await getConnection();
    const [result] = await conn.query(
      ` SELECT subject_id FROM memoriaDB.user 
        WHERE email = ?
      `,
      [email]
    );
    return result ;  // EXISTS 결과 직접 활용
  } catch (err) {
    console.error('이메일 중복 검사 오류:', err.message);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}

//#region 로컬 정보 로드
async function loadGroup(subject_id) {
  let conn;
  try {
    conn = await getConnection();


    // 수정된 쿼리 실행
    const groupResult = await conn.query(`
      SELECT 
        gm.group_id,
        g.name AS group_name,
        gm.permission
      FROM memoriaDB.group_member gm
      JOIN memoriaDB.groups g 
        ON gm.group_id = g.group_id
      WHERE gm.subject_id = ?
    `, [subject_id]);

    if (!groupResult) { throw new Error('그룹을 찾지 못했습니다'); }

    return groupResult;

  } catch (err) {
    console.error("loadGroup ERROR:", err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 비밀번호 변경
async function changePassword(subject_id, password) {
  const hashedPassword = await bcrypt.hash(password, saltRounds);

  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");

    // 쿼리 실행
    const result = await conn.query('UPDATE memoriaDB.user SET password = ? WHERE subject_id = ? ',
      [hashedPassword, subject_id]
    )
    if (!result.affectedRows) throw new Error('비밀번호 변경에 실패했습니다')

    await conn.query("COMMIT");

    return;
  } catch (err) {
    if (conn) await conn.query('ROLLBACK');
    console.error('changePassword Error :', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 이름 변경
async function changeName(subject_id, name) {
  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");

    const result = await conn.query('UPDATE memoriaDB.user SET name = ? WHERE subject_id = ?',
      [name, subject_id]
    );

    if (!result.affectedRows) throw new Error('닉네임 변경에 실패했습니다')

    await conn.query("COMMIT");


    return result;
  }
  catch (err) {
    if (conn) await conn.query('ROLLBACK');
    console.error('changeName ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}
//#region 이름 검색
async function searchName(name) {
  let conn;
  try {
    conn = await getConnection();
    const result = await conn.query(
      'SELECT subject_id, name, picture FROM memoriaDB.user WHERE name LIKE ? ',
      [`%${name}%`]
    );

    if (!result) {
      throw new Error('DB 결과값에 문제가 있습니다.');
    }

    return result;

  } catch (err) {
    console.log('searchName ERROR: ', err.message);
    checkSqlError(err);
    throw err
  } finally {
    if (conn) conn.release();
  }
}










//#region 제목 & 링크 불러오기
async function loadGroupData(group_id) {
  let conn;
  try {
    conn = await getConnection();

    // 병렬 쿼리 실행
    const [notesResult, linksResult] = await Promise.all([
      conn.query(`
        SELECT note_id, title 
        FROM memoriaDB.notes 
        WHERE group_id = ?
      `, [group_id]),

      conn.query(`
        SELECT src_note_id, dst_title 
        FROM memoriaDB.links 
        WHERE group_id = ?
      `, [group_id])
    ]);


    //로드된 노트/링크 개수가 0개여도 성공 처리
    /*if (!notesResult || notesResult.length === 0) {
      throw new Error('그룹 데이터를 찾지 못했습니다');
    } */

    // 노트 데이터 처리
    const titles = Array.isArray(notesResult)
      ? notesResult.map(row => ({
        note_id: row.note_id,
        title: row.title
      }))
      : [];

    // 링크 데이터 처리
    const links = Array.isArray(linksResult)
      ? linksResult.map(row => ({
        src_note_id: row.src_note_id,
        dst_title: row.dst_title
      }))
      : [];

    return { titles, links };

  } catch (err) {
    console.error('loadgroup ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 콘텐츠 불러오기 (group_id 삭제)
// sample [ { title: 'TruE', content: '너만이 아는 이야기[[제목1]][[제목3]]' } ]
async function getContent(note_id, subject_id) {
  let conn;
  try {
    conn = await getConnection();

    const rows = await conn.query( // n.title, n.content 만 받던거 그냥 다 받자.
      `SELECT n.*
       FROM memoriaDB.notes n
       JOIN memoriaDB.group_member gm ON gm.group_id = n.group_id
       WHERE gm.subject_id = ?
         AND n.note_id = ?
       LIMIT 1`,
      [subject_id, note_id]
    );

    // 권한이 없거나 노트가 없으면 null 반환
    return rows.length > 0 ? rows[0] : null;
  } catch (err) {
    console.error('getContent ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}


//#region 노트 수정& 생성
async function upsertNote({ conn, subject_id, title, content, group_id }) {
  try {

    // note_id로 업데이트
    const result = await conn.query(
      `INSERT INTO memoriaDB.notes ( subject_id, title, content, group_id, update_at) VALUES ( ?, ?, ?, ?, NOW())
ON DUPLICATE KEY UPDATE content = VALUES(content), update_at = NOW();`,
      [subject_id, title, content, group_id]
    );


    if (result.affectedRows === 0 || !result) {
      throw new Error("해당 노트를 업로드 / 업데이트 하지 못했습니다")
    }

    return {
      success: true,
      insertId: Number(result.insertId),
      message: `변형된 행 개수 : ${result.affectedRows}`
    };
  } catch (err) {
    console.error(' upsertNote ERROR:', err.message);
    checkSqlError(err);
    throw err;
  }
}

//#region 노트 수정& 제목 변경
async function updateNoteTitle({ conn, note_id, title, content, group_id }) {
  try {
    // 1. Get the old title before making any changes
    const [oldNote] = await conn.query(
      `SELECT title FROM memoriaDB.notes WHERE note_id = ?`,
      [note_id]
    );

    if (!oldNote) {
      throw new Error('수정할 노트를 찾을 수 없습니다.');
    }
    const oldTitle = oldNote.title;

    // 2. Only perform backlink updates if the title has actually changed
    if (oldTitle !== title) {
      // 2a. Check for new title duplication
      const [dup] = await conn.query(
        `SELECT note_id FROM memoriaDB.notes WHERE title = ? AND group_id = ? AND note_id != ?`,
        [title, group_id, note_id]
      );
      if (dup && dup.note_id && dup.note_id !== note_id) {
        throw new Error('새 제목이 이미 존재합니다.');
      }

      // 2b. Update the 'links' table where the old title was a destination
      await conn.query(
        `UPDATE memoriaDB.links SET dst_title = ? WHERE dst_title = ? AND group_id = ?`,
        [title, oldTitle, group_id]
      );
      // region wow
      // 2c. Update the content of any note that linked to the old title
      await conn.query(
        `UPDATE memoriaDB.notes 
         SET content = REPLACE(content, ?, ?), update_at = NOW()
         WHERE group_id = ? AND content LIKE ?`,
        [`[[${oldTitle}]]`, `[[${title}]]`, group_id, `%[[${oldTitle}]]%`]
      );
    }

    // 3. Finally, update the note's own title and content
    const result = await conn.query(
      `UPDATE memoriaDB.notes
       SET title = ?, content = ?, update_at = NOW()
       WHERE note_id = ? AND group_id = ?`,
      [title, content, note_id, group_id]
    );

    return {
      success: true,
      message: `영향을 받은 행의 수: ${result.affectedRows}`
    };
  } catch (err) {
    console.error("updateNoteTitle ERROR:", err.message);
    checkSqlError(err);
    throw err;
  }
}
// #region 노트 수정(TEST)
async function updateNoteContent({ note_id, title, content, subject_id }) {
  let conn;
  console.log('Parameters:', { note_id, title, content, subject_id });

  try {

    console.log()
    conn = await getConnection();
    // 수정 권한 체크
    const [permissionResult] = await conn.query(
      `
      SELECT gm.permission, gm.group_id
      FROM memoriaDB.group_member gm
      JOIN memoriaDB.notes n ON gm.group_id = n.group_id
      WHERE n.note_id = ? AND gm.subject_id = ?
      LIMIT 1
      `,
      [note_id, subject_id]
    );
    console.log(permissionResult);

    const group_id = permissionResult.group_id;

    if (Number(permissionResult.permission) >= 3) { // 3 이상은 viewer
      console.log(permissionResult);
      throw new Error('수정 권한이 없습니다.');
    }

    // 노트 내용 업데이트
    const updateResult = await conn.query(
      `UPDATE memoriaDB.notes SET title = ?, content = ?, update_at = NOW() WHERE note_id = ?`,
      [title, content, note_id]
    );
    console.log(updateResult);


    if (updateResult.affectedRows === 0) {
      throw new Error("업데이트할 노트를 찾지 못했습니다.");
    }

    //   ↓↓ 링크 관리 파트 ↓↓
    const dstTitles = extractDstLinks(content || '');

    if (dstTitles.length > 0) {
      //   기존 링크 조회 (반드시 구조분해 할당 사용)
      const existingLinks = await conn.query(
        `SELECT dst_title FROM memoriaDB.links 
       WHERE src_note_id = ? AND group_id = ?`,
        [note_id, group_id]
      );

      // 문자열 배열로 변환
      const currentDstTitles = existingLinks.map(link => link.dst_title);

      //  추가/삭제 대상 계산
      const toInsert = dstTitles.filter(title => !currentDstTitles.includes(title));
      const toDelete = currentDstTitles.filter(title => !dstTitles.includes(title));

      // 링크 삽입
      for (const dstTitle of toInsert) {
        await conn.query(
          `INSERT INTO memoriaDB.links (group_id, src_note_id, dst_title)
         VALUES (?, ?, ?)`,
          [group_id, note_id, dstTitle]
        );
      }

      // 링크 삭제
      if (toDelete.length > 0) {
        const placeholders = toDelete.map(() => '?').join(',');
        await conn.query(
          `DELETE FROM memoriaDB.links 
         WHERE src_note_id = ? AND group_id = ? AND dst_title IN (${placeholders})`,
          [note_id, group_id, ...toDelete]
        );
      }
    }
    else if (dstTitles.length === 0) {
      const existingLinks = await conn.query(
        `SELECT dst_title FROM memoriaDB.links 
       WHERE src_note_id = ? AND group_id = ?`,
        [note_id, group_id]
      );

      if (existingLinks.length > 0) {
        await conn.query(
          `DELETE FROM memoriaDB.links
          WHERE src_note_id = ? AND group_id = ?`,
          [note_id, group_id]
        )
      }
    }


  } catch (err) {
    console.error('updateNoteContent ERROR :', err.message);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}



//#region 노트 통합 관리
async function integratedUpsertNote({ subject_id, note_id, title, content, group_id }) {
  let conn;
  try {
    let finalNoteId;
    let result;

    conn = await getConnection()
    await conn.query("START TRANSACTION");


    // 1-A. 새로운 노트 생성
    if (note_id === -2) { // 새 노트 생성 = -2
      result = await conn.query(
        `INSERT INTO memoriaDB.notes ( subject_id, title, content, group_id, update_at)
         VALUES ( ?, ?, ?, ?, NOW());`,
        [subject_id, title, content, group_id]
      );

      if (result.affectedRows === 0 || !result) {
        throw new Error('해당 노트를 업로드 하지 못했습니다')
      }

      finalNoteId = Number(result.insertId)
    }
    // 1-B. 기존 노트를 업데이트
    else {

      // 수정 전 노트 제목 검색
      const [oldNote] = await conn.query(
        `SELECT title FROM memoriaDB.notes WHERE note_id = ?`,
        [note_id]
      );

      if (!oldNote) {
        throw new Error('수정할 노트를 찾을 수 없습니다.');
      }
      const oldTitle = oldNote.title;

      if (oldTitle !== title) {

        const [dup] = await conn.query(
          `SELECT note_id FROM memoriaDB.notes WHERE title = ? AND group_id = ? AND note_id != ?`,
          [title, group_id, note_id]
        );
        if (dup && dup.note_id && dup.note_id !== note_id) {
          throw new Error('새 제목이 이미 존재합니다.');
        }
        await Promise.all([
          conn.query(
            `UPDATE memoriaDB.links SET dst_title = ? WHERE dst_title = ? AND group_id = ?`,
            [title, oldTitle, group_id]
          ),

          //  수정 전 기존 노트 이름으로 된 링크 수정
          conn.query(
            `UPDATE memoriaDB.notes 
         SET content = REPLACE(content, ?, ?), update_at = NOW()
         WHERE group_id = ? AND content LIKE ?`,
            [`[[${oldTitle}]]`, `[[${title}]]`, group_id, `%[[${oldTitle}]]%`]
          )

        ]);
      }


      //  제목 및 내용 업데이트
      result = await conn.query(
        `UPDATE memoriaDB.notes
       SET title = ?, content = ?, update_at = NOW()
       WHERE note_id = ? AND group_id = ?`,
        [title, content, note_id, group_id]
      );

      if (result.affectedRows === 0 || !result) {
        throw new Error("해당 노트를 업데이트 하지 못했습니다")
      }

      finalNoteId = note_id;
    }



    const dstTitles = extractDstLinks(content || '');
    let linkResult = null;


    if (dstTitles.length > 0) {
      //  2-1. 기존 링크 조회 (반드시 구조분해 할당 사용)
      const existingLinks = await conn.query(
        `SELECT dst_title FROM memoriaDB.links 
       WHERE src_note_id = ? AND group_id = ?`,
        [note_id, group_id]
      );

      // 2-2. 문자열 배열로 변환
      const currentDstTitles = existingLinks.map(link => link.dst_title);

      // 2-3. 추가/삭제 대상 계산
      const toInsert = dstTitles.filter(title => !currentDstTitles.includes(title));
      const toDelete = currentDstTitles.filter(title => !dstTitles.includes(title));

      // 2-4. 링크 삽입
      for (const dstTitle of toInsert) {
        await conn.query(
          `INSERT INTO memoriaDB.links (group_id, src_note_id, dst_title)
         VALUES (?, ?, ?)`,
          [group_id, src_note_id, dstTitle]
        );
      }

      // 2-5. 링크 삭제
      if (toDelete.length > 0) {
        const placeholders = toDelete.map(() => '?').join(',');
        await conn.query(
          `DELETE FROM memoriaDB.links 
         WHERE src_note_id = ? AND group_id = ? AND dst_title IN (${placeholders})`,
          [src_note_id, group_id, ...toDelete]
        );
      }

      linkResult = { inserted: toInsert.length, deleted: toDelete.length };
      result.linkChanges = linkResult;

    }

    conn.query("COMMIT");

    const response = {
      success: true,
      insertId: Number(finalNoteId),
      message: `변형된 행 개수 : ${result.affectedRows}`
    };

    if (linkResult) {
      response.linkChanges = linkResult;
    }

    return response;
  } catch (err) {
    if (conn) conn.query("ROLLBACK");

    console.error(' upsertNote ERROR:', err.message);
    checkSqlError(err);
    throw err;
  }
  finally {
    if (conn) conn.release();  // 안넣는 이유 : API에서 conn을 직접 관리하기 때문 : Transaction 때문에
  }

}

//#region 노트 삭제하기 
async function deleteNote({ note_id, group_id, subject_id }) {
  let conn;
  try {
    conn = await getConnection();
    const [permission] = await conn.query('SELECT permission FROM memoriaDB.group_member WHERE group_id =? AND subject_id =?',
      [group_id, subject_id]
    );
    if (!permission) {
      throw new Error(`${subject_id}는 그룹 ${group_id}의 멤버가 아닙니다`);
    }

    // 호스트(0), 어드민(1), 에디터(2) 권한이 있는 경우에만 삭제
    if (permission.permission >= 3) { throw new Error(`삭제 권한이 없습니다.`); }

    const result = await conn.query(`DELETE FROM memoriaDB.notes WHERE note_id = ? AND group_id = ?`,
      [note_id, group_id]
    );


    if (result.affectedRows === 0) {
      throw new Error('삭제할 노트를 찾지 못했습니다');
    }


    console.log('삭제 결과:', {
      affectedRows: result.affectedRows,
      message: `${result.affectedRows}개 행 삭제됨`
    });
    return result;
  } catch (err) {
    console.error('deleteNote ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}

//#region 링크 추가/유지/삭제
async function manageLinks(conn, group_id, src_note_id, dstTitles) {
  try {

    // 0.dstTitles가 0일 경우. 즉 모든 링크를 삭제해야 하는 경우.
    if (dstTitles === 0 || (Array.isArray(dstTitles) && dstTitles.length === 0)) {
      const deleteResult = await conn.query(
        `DELETE FROM memoriaDB.links 
     WHERE src_note_id = ?`,
        [src_note_id]
      );

      return { inserted: 0, deleted: deleteResult.affectedRows };
    }




    // 1. 기존 링크 조회 (반드시 구조분해 할당 사용)
    const existingLinks = await conn.query(
      `SELECT dst_title FROM memoriaDB.links 
       WHERE src_note_id = ? AND group_id = ?`,
      [src_note_id, group_id]
    );

    // 2. 문자열 배열로 변환
    const currentDstTitles = existingLinks.map(link => link.dst_title);
    const currentSet = new Set(currentDstTitles);
    const newSet = new Set(dstTitles);

    // 3. 추가/삭제 대상 계산
    const toInsert = dstTitles.filter(title => !currentSet.has(title));
    const toDelete = currentDstTitles.filter(title => !newSet.has(title));

    // 4. 링크 삽입
    let insertedCount = 0;
    if (toInsert.length > 0) {
      const values = toInsert.map(title => [group_id, src_note_id, title]);
      const placeholders = values.map(() => '(?, ?, ?)').join(',');
      const flatValues = values.flat();

      const insertResult = await conn.query(
        `INSERT INTO memoriaDB.links (group_id, src_note_id, dst_title) 
         VALUES ${placeholders}`,
        flatValues
      );
      insertedCount = insertResult.affectedRows;
    }

    // 5. 링크 삭제
    let deletedCount = 0;
    if (toDelete.length > 0) {
      const placeholders = toDelete.map(() => '?').join(',');
      const deleteResult = await conn.query(
        `DELETE FROM memoriaDB.links 
         WHERE src_note_id = ? AND group_id = ? AND dst_title IN (${placeholders})`,
        [src_note_id, group_id, ...toDelete]
      );
      deletedCount = deleteResult.affectedRows;
    }

    return { inserted: insertedCount, deleted: deletedCount };
  } catch (err) {
    console.error('manageLink ERROR :', err.message);
    checkSqlError(err);
    throw err;
  }
}



// #region ···그룹 관련 처리···



// #region 노트의 소속 그룹 찾기

async function findGroup(note_id) {
  let conn;
  try {
    conn = await getConnection();

    const [group_id] = await conn.query("SELECT group_id FROM memoriaDB.notes WHERE note_id = ? LIMIT 1",
      [note_id]
    );
    // console.log(result)''
    return group_id.group_id;

  } catch (err) {
    console.error(`findGroup ERROR: ${err.message}`);
    checkSqlError(err);
    throw err;
  }
  finally {
    if (conn) conn.release();
  }
}

// #region 그룹 생성
async function createGroup(subject_id, group_name) {
  let conn;
  try {
    conn = await getConnection();
    // 여기 트랜젝션은 DB 안에있고.... 어디는 api에 있고... 흠.........................................................................
    await conn.query("START TRANSACTION"); //트랜잭션 세팅

    // 1. 그룹 생성 
    const groupResult = await conn.query(
      `INSERT INTO memoriaDB.groups (name) VALUES (?)`,
      [group_name]
    );

    if (!groupResult.affectedRows) {
      throw new Error('그룹 생성에 실패했습니다');
    }

    // 2. 생성된 group_id 추출
    const group_id = groupResult.insertId;

    // 3. 호스트 멤버 추가
    await conn.query(
      `INSERT INTO memoriaDB.group_member 
       (group_id, subject_id, permission) 
       VALUES (?, ?, 0)`,
      [group_id, subject_id]
    );


    //4. 최초 생성 시의 노트 지급 TODO: 정상 동작하는지 확인하기
    await conn.query(
      `INSERT INTO memoriaDB.notes
      (title, content, subject_id, update_at, group_id)
      VALUES( ?, ?,?, NOW(), ?)`,
      ['새로운 페이지', ' ', subject_id, group_id]
    )

    await conn.query("COMMIT"); // 트랜잭션 커밋
    return { success: true, group_id };

  } catch (err) {
    if (conn) await conn.query("ROLLBACK"); // 트랜잭션 롤백
    console.error(`createGroup ERROR: ${err.message}`);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}


// #region 그룹 삭제
async function deleteGroup(subject_id, group_id) {
  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");

    // 0. 호스트 확인
    const check = await conn.query(
      `SELECT 1 FROM memoriaDB.group_member 
       WHERE subject_id = ? AND group_id = ? AND permission = 0
       LIMIT 1`,
      [subject_id, group_id]
    );

    if (!check || check.length === 0) { throw new Error(`호스트 권한 없음!`); }

    // 1. 그룹 삭제
    const deleteResult = await conn.query(
      `DELETE FROM memoriaDB.groups WHERE group_id = ?`,
      [group_id]
    );
    // 영향받은 행이 없으면 그룹이 존재하지 않음
    if (deleteResult.affectedRows === 0) { throw new Error('삭제할 그룹이 존재하지 않습니다'); }

    await conn.query("COMMIT");
    return {
      success: true,
      group_id,
      affecttedRows: deleteResult.affectedRows
    };

  } catch (err) {
    if (conn) await conn.query("ROLLBACK");
    console.error(`deleteGroup ERROR: ${err.message}`);
    checkSqlError(err);
    throw err;
  } finally { if (conn) conn.release(); }
}

async function loadMembers(group_id) {
  let conn;
  try {
    conn = await getConnection();

    const members = await conn.query(`
      SELECT u.subject_id, u.VoiceFilePath, gm.permission , u.name FROM memoriaDB.group_member gm
      JOIN memoriaDB.user u
      ON gm.subject_id = u.subject_id
      WHERE gm.group_id = ?`,
      [group_id]
    )


    return members
  } catch (err) {
    console.error(err.message)
    checkSqlError(err);
    throw new Error('데이터베이스 처리중 오류 :', err.message);
  } finally {
    if (conn) conn.release();
  }
}


//#region 그룹 멤버 초대
// 수정할 권한 등급인 permission은 1,2,3중 하나.
async function inviteMember(sender, recipient, group_id, permission) {
  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");


    // 1. 발신자 권한 확인
    const [rows] = await conn.query(
      `SELECT permission FROM memoriaDB.group_member 
       WHERE group_id = ? AND subject_id = ? AND permission IN (0, 1)
       LIMIT 1`,
      [group_id, sender]
    );
    if (!rows) { throw new Error('초대 권한이 없거나, 그룹에 포함되지 않는 사용자 입니다'); }

    const senderPermission = rows.permission;
    if (senderPermission >= permission) { throw new Error('자신과 같거나 높은 등급으로 초대할 수 없습니다'); }

    // const [dup] = await conn.query(
    //   `SELECT permission FROM memoriaDB.group_member
    //   WHERE group_id = ? AND subject_id = ?`
    //   , [group_id, recipient]
    // );
    // if (!dup) {
    //   throw new Error('이미 그룹에 있는 사용자입니다');
    // }


    // 2. 수신자 그룹 참여 처리
    await conn.query(
      `INSERT INTO memoriaDB.group_member 
       (group_id, subject_id, permission) 
       VALUES (?, ?, ?)`,
      [group_id, recipient, permission]
    );

    await conn.query("COMMIT");
    return {
      success: true,
      message: `${recipient} 사용자를 ${permission} 권한으로 초대했습니다`
    };

  } catch (err) {
    if (conn) await conn.query("ROLLBACK");

    // 중복 초대 시 오류 처리
    if (err.code === 'ER_DUP_ENTRY') {
      throw new Error('이미 그룹에 참여중인 사용자입니다');
    }

    checkSqlError(err);
    console.error(`invite ERROR: ${err.message}`);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 그룹 멤버 추방
async function kickMember(sender, recipient, group_id) {
  let conn;
  try {
    conn = await getConnection();
    await conn.query("START TRANSACTION");


    // 2. 신청자 권한 확인
    const [sender_info] = await conn.query(
      `SELECT permission FROM memoriaDB.group_member 
       WHERE group_id = ? AND subject_id = ?
       LIMIT 1`,
      [group_id, sender]
    );

    if (sender_info.length === 0) {
      throw new Error('사용자를 해당 그룹에서 찾을 수 없습니다');
    }

    if (![0, 1].includes(sender_info.permission)) {
      throw new Error('사용자의 등급 수정 권한이 없습니다');
    }

    const sender_permission = sender_info.permission;


    // 3. 대상 권한 확인
    const [recipient_info] = await conn.query(
      `SELECT permission FROM memoriaDB.group_member 
       WHERE group_id = ? AND subject_id = ?
       LIMIT 1`,
      [group_id, recipient]
    );

    if (!recipient_info.length === 0) {
      throw new Error('추방 대상이 없거나, 그룹에 포함되지 않습니다');
    }

    const recipient_permission = recipient_info.permission;



    if (sender_permission >= recipient_permission) {
      throw new Error('자신과 같거나 높은 등급의 대상을 추방할 수 없습니다');
    }



    // 4. 대상 추방 처리
    const result = await conn.query(
      `DELETE FROM memoriaDB.group_member 
       where group_id = ? AND subject_id = ?`,
      [group_id, recipient]
    );


    await conn.query("COMMIT");
    return {
      success: true,
      message: `${recipient} GET OUT!!!`,
      affectedRows: result.affectedRows
    };

  } catch (err) {
    if (conn) await conn.query("ROLLBACK");
    console.error('kickMemberError:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}


// #region  멤버 권한 수정
async function authorizeMember(sender, recipient, permission, group_id) {
  let conn;
  try {
    conn = await getConnection();

    await conn.query("START TRANSACTION")

    // 1. 신청자 권한 확인 
    const [sender_info] = await conn.query(
      `SELECT permission FROM memoriaDB.group_member 
       WHERE group_id = ? AND subject_id = ?
       LIMIT 1`,
      [group_id, sender]
    );

    ////////////////////
    if (sender_info.length === 0) {
      throw new Error('사용자를 해당 그룹에서 찾을 수 없습니다');
    }

    if (![0, 1].includes(sender_info.permission)) {
      throw new Error('사용자의 등급 수정 권한이 없습니다');
    }

    const sender_permission = sender_info.permission;

    // 2. 대상 권한 확인
    const [recipient_info] = await conn.query(
      `SELECT permission FROM memoriaDB.group_member 
       WHERE group_id = ? AND subject_id = ?
       LIMIT 1`,
      [group_id, recipient]
    );

    if (recipient_info.length === 0) {
      throw new Error('대상을 그룹에서 찾을 수 없습니다');
    }

    const recipient_permission = recipient_info.permission;

    if (sender_permission >= recipient_permission) {
      throw new Error('자신과 같거나 높은 등급의 대상의 권한을 수정할 수 없습니다');
    }
    if (sender_permission === permission) {
      throw new Error('같은 등급으로 변경할 수 없습니다.');
    }

    const result = await conn.query(
      `UPDATE  memoriaDB.group_member 
       SET permission = ?
       WHERE group_id = ? AND subject_id = ?`,
      [permission, group_id, recipient]
    );

    if (result.changedRows === 0) {

      throw new Error(` ${recipient}의 권한 수정에 실패했습니다.`)
    }

    await conn.query("COMMIT");

    return {
      success: true,
      message: `${recipient} 사용자의 권한을 ${permission}으로 변경했습니다`,
      affectedRows: result.affectedRows
    };

  } catch (err) {
    if (conn) await conn.query("ROLLBACK");
    console.error(`invite ERROR: ${err.message}`);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region AI 대화기록 관련




//#region 채팅 세션 생성
async function insertChatSession({ note_id, group_id, subject_id }) {
  let conn;
  try {
    conn = await getConnection();
    const [session] = await conn.query(`SELECT cs.session_id FROM chat_sessions cs  WHERE cs.note_id = ? AND cs.group_id = ? AND cs.subject_id = ?`, [note_id, group_id, subject_id]);

    if (session !== undefined && session.session_id) return {
      success: false,
      session_id: session.session_id
    };

    const result = await conn.query(
      `INSERT INTO chat_sessions (note_id, group_id, subject_id, created_at, updated_at)
       VALUES (?, ?, ?, NOW(), NOW())`,
      [note_id, group_id, subject_id]
    );

    return {
      success: true,
      session_id: String(result.insertId)
    };
  } catch (err) {
    console.error("insertChatSession ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

// #region 채팅 세션 조회
async function findChatSession({ note_id, group_id, subject_id }) {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      `SELECT session_id FROM chat_sessions WHERE note_id = ? AND group_id = ? AND subject_id = ? ORDER BY created_at DESC LIMIT 1`,
      [note_id, group_id, subject_id]
    );
    return rows.length > 0 ? String(rows[0].session_id) : null;
  } catch (err) {
    console.error("findChatSession ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}



//#region 채팅 저장
async function insertChatMessage({ session_id, sender_type, message_text, timestamp, message_order }) {
  let conn;
  try {
    conn = await getConnection();

    const result = await conn.query(
      `INSERT INTO chat_messages (session_id, sender_type, message_text, timestamp, message_order)
       VALUES (?, ?, ?, ?, ?)`,
      [session_id, sender_type, message_text, timestamp, message_order]
    );

    return {
      success: true,
      message_id: result.insertId
    };
  } catch (err) {
    console.error("insertChatMessage ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 세션 메시지 불러오기
async function selectChatMessages({ session_id }) {
  let conn;
  try {
    conn = await getConnection();

    const rows = await conn.query(
      `SELECT * FROM chat_messages
       WHERE session_id = ?
       ORDER BY message_order ASC`,
      [session_id]
    );

    // Convert BigInt values to String before returning
    return rows.map(row => ({
      ...row,
      message_id: String(row.message_id),
      session_id: String(row.session_id),
      message_order: String(row.message_order)
    }));
  } catch (err) {
    console.error("selectChatMessages ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

//#region 채팅 세션 삭제
//세션만 지우면, 메시지는 ON DELETE CASCADE로 자동 삭제됨
async function deleteChatSession({ session_id, subject_id }) {
  let conn;
  try {
    conn = await getConnection();

    const result = await conn.query(
      `DELETE FROM chat_sessions WHERE session_id = ? AND subject_id = ?`,
      [session_id, subject_id]
    );

    return {
      success: result.affectedRows > 0,
      message: `${result.affectedRows}개의 세션 삭제됨`
    };
  } catch (err) {
    console.error("deleteChatSession ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}



// #region 음성 샘플 관련





// #region 특정 그룹의 멤버들의 닉네임과 샘플 파일 정보만 조회
async function getGroupMembers(group_id) {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(`
      SELECT gm.subject_id, u.VoiceFilePath, u.name
      FROM memoriaDB.group_member gm
      JOIN memoriaDB.user u
        ON gm.subject_id = u.subject_id
      WHERE gm.group_id = ?
    `, [group_id]);
    return rows;
  } catch (err) {
    console.error('getGroupMembers ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

// #region 음성 파일 경로 업데이트
async function updateVoiceFilePath(subjectId, VoiceFilePath) {
  let conn;
  try {
    conn = await getConnection();
    const sql = 'UPDATE user SET VoiceFilePath = ? WHERE subject_id = ?';
    const result = await conn.query(sql, [VoiceFilePath, subjectId]);
    if (!result.affectedRows) {
      throw new Error('업데이트 실패: 해당 사용자가 존재하지 않습니다');
    }
    return result;
  } catch (err) {
    console.error('updateVoiceFilePath ERROR:', err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}

// #region 사용자 음성 파일 경로 조회
async function getUserVoiceFilePath(subject_id) {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      'SELECT VoiceFilePath FROM memoriaDB.user WHERE subject_id = ?',
      [subject_id]
    );
    return rows.length > 0 ? rows[0] : null;
  } catch (err) {
    console.error('getUserVoiceFilePath ERROR:', err.message);
    checkSqlError(err);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}


async function getPermission(group_id, subject_id) {
  let conn;
  try {
    conn = await pool.getConnection();
    const sql = 'SELECT permission FROM group_members WHERE group_id = ? AND subject_id = ?';
    const rows = await conn.query(sql, [group_id, subject_id]);

    if (rows && rows.length > 0) {
      return rows[0].permission; // 0, 1, 2 등의 권한 값을 반환
    } else {
      return null; // 해당 그룹에 사용자가 없으면 null 반환
    }
  } catch (error) {
    console.error('[DB][getPermission] 쿼리 실행 중 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

async function selectAllChatSessionsForUser({ subject_id }) {
  let conn;
  try {
    conn = await getConnection();
    // JOIN을 통해 노트 제목과 그룹 이름도 함께 가져옵니다.
    const rows = await conn.query(
      `SELECT
         cs.session_id,
         cs.note_id,
         cs.group_id,
         cs.updated_at,
         n.title AS note_title,
         g.name AS group_name
       FROM chat_sessions cs
       LEFT JOIN notes n ON cs.note_id = n.note_id
       LEFT JOIN \`groups\` g ON cs.group_id = g.group_id
       WHERE cs.subject_id = ?
       ORDER BY cs.updated_at DESC`,
      [subject_id]
    );
    return rows.map(row => ({
      ...row,
      session_id: String(row.session_id),
      note_id: String(row.note_id),
      group_id: String(row.group_id)
    }));
  } catch (err) {
    console.error("selectAllChatSessionsForUser ERROR:", err.message);
    throw err;
  } finally {
    if (conn) conn.release();
  }
}



// async function fetchNotesFromDatabase(noteIds)
// {
//  let conn;
//  try {
//   conn = await getConnection();
//   const rows = await conn.query(`
//       SELECT id, title, content, created_at, updated_at 
//       FROM notes 
//       WHERE id IN (${noteIds.map(() => '?').join(',')})
//     `;
//  }catch(err){
//   checkSqlError(err);
//   throw err;
//  }finally{
//   if(conn) conn.release();
//  }
// }


module.exports = {
  getConnection,
  createUser,         // 로컬 회원가입
  updateUser,         // 회원 정보 갱신
  getUser,            // 회원 정보 확인
  getName,
  checkEmailExists,   // 이메일 인증용
  fetchImageBuffer,   // 이미지 로딩
  updateProfileImage, // 프로필 사진 업데이트
  saveRefreshToken,   // 갱신 토큰 저장
  changePassword,     // 비밀번호 변경
  changeName,         // 이름 변경
  searchName,         // 이름으로 유저 검색


  loadGroup,          // 그룹 목록
  loadGroupData,      // 그룹 노트 목록
  getContent,         // 메모 내용 확인 
  upsertNote,         // 메모 생성&갱신 
  updateNoteTitle,    // 메모 제목 변경&갱신 
  updateNoteContent,  // 메모 주기적 갱신 기능()
  manageLinks,        // 링크 추가&유지&삭제  
  deleteNote,         // 메모 삭제 
  integratedUpsertNote, // TODO : 이 함수를 실험 한 뒤 기존의 UPSERT용 함수와 바꿀것.

  findGroup,          // 노트의 소속 그룹 확인
  createGroup,        // 그룹 생성
  deleteGroup,        // 그룹 삭제
  inviteMember,       // 멤버 초대
  kickMember,         // 멤버 추방
  authorizeMember,    // 멤버 등급 조정
  loadMembers,

  insertChatSession,  // AI 채팅 세션 생성
  findChatSession,    // 채팅 세션 조회
  insertChatMessage,  // AI 채팅 메시지 저장
  selectChatMessages, // 세션 메시지들 조회
  deleteChatSession,  // 세션 삭제

  getGroupMembers,     // 그룹 멤버 정보 조회  
  updateVoiceFilePath,  // 음성 파일 경로 업데이트
  getUserVoiceFilePath, // 사용자 음성 파일 경로 조회

  selectAllChatSessionsForUser,
  getPermission,
  
};

