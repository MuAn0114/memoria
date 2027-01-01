require('dotenv').config();
const mariadb = require('mariadb');

// MariaDB 연결 풀 생성
const pool = mariadb.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  connectionLimit: parseInt(process.env.DB_CONN_LIMIT || '10'),
  acquireTimeout: parseInt(process.env.DB_ACQUIRE_TIMEOUT || '30000'),
  supportBigNumbers: true,
  bigNumberStrings: true
});

async function getGroupNameById(groupId) {
  let conn;
  try {
    conn = await pool.getConnection();
    const sql = 'SELECT name FROM `groups` WHERE group_id = ? LIMIT 1;';
    const rows = await conn.query(sql, [groupId]);
    if (rows.length > 0) {
      return rows[0].name; // 방 이름 반환
    } else {
      return null; // 없는 그룹 아이디일 경우 null 반환
    }
  } catch (error) {
    console.error('[DB][getGroupNameById] 쿼리 실행 중 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

async function checkGroupExists(groupId) {
  const sql = 'SELECT group_id FROM `groups` WHERE group_id = ? LIMIT 1;';
  try {
    const rows = await pool.query(sql, [groupId]);
    return rows.length > 0;
  } catch (error) {
    console.error('[DB][checkGroupExists] 쿼리 실행 중 오류:', error);
    return false;
  }
}

async function createNote(groupId, initialContent) {
  let conn;
  try {
    conn = await pool.getConnection();

    const now = new Date();
    const datePart = now.toISOString().slice(0, 10);
    const timePart = [
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0')
    ].join(':');

    const title = `${groupId}번 방 회의록 (${datePart} ${timePart})`;

    const sql = 'INSERT INTO notes (title, content, group_id, update_at) VALUES (?, ?, ?, NOW())';
    const result = await conn.query(sql, [title, initialContent, groupId]);
    console.log(`[DB][createNote] 새 노트 생성 성공. note_id: ${result.insertId}, title: "${title}"`);
    return result.insertId; 
  } catch (error) {
    console.error('[DB][createNote] 쿼리 실행 중 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

async function appendToNote(noteId, contentToAppend) {
  let conn;
  try {
    conn = await pool.getConnection();
    const sql = 'UPDATE notes SET content = CONCAT(IFNULL(content, ""), ?), update_at = NOW() WHERE note_id = ?';
    const result = await conn.query(sql, [contentToAppend, noteId]);
    return result;
  } catch (error) {
    console.error('[DB][appendToNote] 쿼리 실행 중 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

async function getPermission(group_id, subject_id) {
  let conn;
  try {
    conn = await pool.getConnection();
    const sql = 'SELECT permission FROM group_member WHERE group_id = ? AND subject_id = ?';
    const rows = await conn.query(sql, [group_id, subject_id]);

    if (rows && rows.length > 0) {
      return rows[0].permission; // 권한 반환
    } else {
      return null; // 권한 없음
    }
  } catch (error) {
    console.error('[DB][getPermission] 쿼리 실행 중 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

// 내 subject_id로 소속된 group_id와 각 그룹별 인원수 및 이름 반환
async function getGroupsWithMemberCountBySubjectId(subject_id) {
  let conn;
  try {
    conn = await pool.getConnection();
    const sql = `
      SELECT 
        gm.group_id, 
        g.name,                         
        COUNT(gm2.subject_id) AS member_count
      FROM group_member gm
      JOIN group_member gm2 ON gm.group_id = gm2.group_id
      JOIN groups g ON gm.group_id = g.group_id  
      WHERE gm.subject_id = ?
      GROUP BY gm.group_id, g.name        
      ORDER BY gm.group_id
    `;
    const rows = await conn.query(sql, [subject_id]);
    return rows; 
  } catch (error) {
    console.error('[DB][getGroupsWithMemberCountBySubjectId] 오류:', error);
    throw error;
  } finally {
    if (conn) conn.release();
  }
}

module.exports = {
  getGroupNameById,
  checkGroupExists,
  appendToNote,
  createNote,
  getPermission,
  getGroupsWithMemberCountBySubjectId,
  pool
};
