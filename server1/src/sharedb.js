// src/sharedb.js
const { updateNoteContent, getContent, findGroup, loadGroupData } = require('./DB');
const ShareDB = require('sharedb');
const mysql = require('sharedb-mysql');


let io = null;

function initShareDB(socketIO) {
  io = socketIO;
}



const db = mysql({
  db: {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || 'memoriaDB',
    connectionLimit: process.env.DB_CONN_LIMIT || 50,
    acquireTimeout: process.env.DB_ACQUIRE_TIMEOUT || 10000
  }
});

const backend = new ShareDB({ db });

let currentSubjectId = null;

backend.use('connect', (context, done) => {
  const { req } = context;

  if (!context.req) {
    // ✅ 내부 호출 시 권한 정보 복원
    if (currentSubjectId) {
      context.agent.custom = { subject_id: currentSubjectId };
      console.log('⚠️ 내부 호출 - 권한 복원:', currentSubjectId);
    }
    return done();
  }

  if (!req?.headers?.cookie) {
    console.log('❌ 🍪 없음 또는 req 객체 없음');
    return done(new Error('🍪가 없습니다'));
  }


  // JWT 토큰 추출 로직
  const jwt = require('jsonwebtoken');
  const extractTokenFromCookie = (cookieStr) => {
    const cookies = cookieStr.split(';');
    const providers = ['local', 'google', 'kakao', 'naver'];
    for (const provider of providers) {
      const key = `accessToken_${provider}`;
      for (const cookie of cookies) {
        const [k, v] = cookie.trim().split('=');
        if (k === key) return v;
      }
    }
    return null;
  };



  const token = extractTokenFromCookie(req.headers.cookie);
  if (!token) {
    return done();
  }
  else {
    const user = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
    context.agent.custom = { subject_id: user.subject_id };
    currentSubjectId = user.subject_id; // ✅ 캐시에 저장
    //console.log(`✅ ShareDB 연결: subject_id=${user.subject_id}`);
  }

  try {
    const user = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
    context.agent.custom = { subject_id: user.subject_id };
    currentSubjectId = user.subject_id;
    console.log(`✅ ShareDB 연결: subject_id=${user.subject_id}`);
    done();
  } catch (err) {
    console.log('❌ 토큰 검증 실패:', err.message);
    done(new Error(`유효하지 않은 토큰, 범인 : ${subject_id}`));
  }
});


backend.use('readSnapshots', async (context, next) => {
  if (context.collection !== 'notes') return next();

  const missingDocs = context.snapshots.filter(snapshot =>
    (snapshot.type === null || !snapshot.type) && snapshot.v === 0
  );

  if (missingDocs.length === 0) return next();

  try {
    
    const noteData = await getContent(missingDocs.map(doc => doc.id), currentSubjectId);

    for (const snapshot of missingDocs) {

      if (noteData) {
        snapshot.type = 'json0'; 
        snapshot.v = 1; 
        snapshot.data = {
          title: noteData.title || '',
          content: noteData.content || '',
          created_at: noteData.created_at,
          updated_at: noteData.update_at
        };

        snapshot.m = {
          mtime: Date.now(),
          ctime: noteData.created_at ? new Date(noteData.created_at).getTime() : Date.now()
        };

        const doc = backend.connect().get('notes', snapshot.id);
        await new Promise((resolve, reject) => {
          doc.create({ title: noteData.title, content: noteData.content }, 'json0', createErr => {
            console.log(`문서 생성 시도함.${noteData.title}`);
            if (createErr) {
              console.error(`❌ 문서 생성 실패: ${snapshot.id}`, createErr);
              return reject(createErr);
            }

            console.log(`✅ 문서 생성 성공: ${snapshot.id}`);
            resolve();
          });
        });
        console.log(`✅ Populated snapshot for note ${snapshot.id}`);
      } else {
        console.log(`⚠️ Note ${snapshot.id} not found in notes table`);
      }
    }
  } catch (error) {
    console.error('❌ Error fetching from notes table:', error);
  }

  next();
});

backend.use('afterSubmit', async (context, done) => {
  if (context) {
    console.log(context.snapshot.data.content);
  }
  done();
});

// 각 note_id별 타이머를 저장할 Map
const noteTimers = new Map();


backend.use('afterWrite', async (context, done) => {
  if (context.collection !== 'notes') return done();

  const { id, snapshot } = context;
  const { title, content } = snapshot.data;
  const subject_id = context.agent.custom?.subject_id;

  try {
    // 기존 타이머가 있다면 취소
    if (noteTimers.has(id)) {
      clearTimeout(noteTimers.get(id));
    }

    // 새로운 타이머 설정 (10초 후 실행)
    const timerId = setTimeout(async () => {
      try {
        await updateNoteContent({
          note_id: id,
          title,
          content,
          subject_id
        });
        console.log(`✅ 노트: ${id}가 디바운스 후 성공적으로 업데이트 되었습니다`);

        const contentData = await getContent(id, subject_id);
        const group_id = await findGroup(id); 
        const room = String(group_id);
        const groupData = await loadGroupData(group_id);
        
        console.log()

        if (io) {
          io.to(room).emit('content', { contentData: contentData }); 
          io.to(room).emit('notes', {groupData: groupData});

          console.log(' 또한, 해당 내용을 socketIO로 전달했습니다.')

        }
        else {
          console.warn(' ⚠️ 소켓IO ↔ shareDB 연동 실패?!');
        }

      } catch (err) {
        console.error(`❌ Debounced update ERROR for note ${id}:`, err);
      } finally {
        // 완료 후 타이머 정보 삭제
        noteTimers.delete(id);
      }
    }, 3000); // 3초

    // 타이머 정보 저장
    noteTimers.set(id, timerId);

    console.log(`⏱️ Timer set for note ${id} (${noteTimers.size} active timers)`);
    // 노트 연결한 사용자들에게 브로드캐스트 하는 로직 추가

  } catch (err) {
    console.error(`❌ Timer setup ERROR for note ${id}:`, err);
  } finally {
    done();
  }
});


module.exports = backend;
module.exports.initShareDB = initShareDB;