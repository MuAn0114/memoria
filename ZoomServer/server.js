require('dotenv').config();
const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const mediasoup = require("mediasoup");
const fs = require("fs");
const path = require("path");
const speech = require("@google-cloud/speech");
const { convertPptOrPdfToPng } = require("./convert");
const multer = require("multer");
const cors = require("cors");
const { v4: uuidv4 } = require("uuid");

// 1. DB 유틸 import (경로 주의! db.js에서 pool, ... 가져오기)
const db = require("./utils/db"); // 이 경로는 실제 서버 구조에 맞추세요!
const { ALLOWED_ORIGINS, isAllowedOrigin, requireUser, requireMember, socketAuth } = require("./utils/auth");

const app = express();
const server = http.createServer(app);
const PORT = 5001;


function getCurrentDateTimeString() {
  const now = new Date();
  return now
    .toISOString()
    .replace(/:/g, '-')
    .replace(/\..+/, '');
}

app.use(cors({
  origin: ALLOWED_ORIGINS,
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".webm";
    cb(null, `${uuidv4()}${ext}`);
  },
});
const upload = multer({ storage });

// 아래 모든 경로는 로그인이 필요하다
app.use(requireUser);

const memberOfUploadRoom = requireMember((req) => req.body?.roomId);
const memberOfQueryRoom = requireMember((req) => req.query.roomId);
const memberOfQueryGroup = requireMember((req) => req.query.groupId);
const memberOfParamRoom = requireMember((req) => req.params.roomId);

// shortcut: 슬라이드는 로그인만 확인하고 추측 불가능한 UUID 파일명에 의존, 그룹별 차단이 필요하면 방별 폴더로 분리
app.use("/slides", express.static("output"));
app.get("/uploads/:roomId/:filename", memberOfParamRoom, (req, res) => {
  res.sendFile(req.params.filename, { root: path.join(__dirname, "uploads", req.params.roomId) });
});

app.post("/upload", upload.single("file"), memberOfUploadRoom, async (req, res) => {
  const filePath = req.file.path;
  const originalName = req.file.originalname;
  try {
    const slidePaths = await convertPptOrPdfToPng(filePath, originalName);
    const slideFiles = slidePaths.map(p => path.basename(p));
    res.json({ slides: slideFiles });
    const { roomId } = req.body;
    if (roomId) {
      io.in(roomId).emit("slides-update", slideFiles);
    }
  } catch (err) {
    if (!res.headersSent) res.status(500).send("변환 실패");
    console.error(err);
  }
});

app.post("/api/upload-recording", upload.single("video"), memberOfUploadRoom, (req, res) => {
  const { roomId } = req.body;
  if (!req.file || !roomId) {
    return res.status(400).json({ error: "No file or roomId" });
  }

  const uploadDir = path.join(__dirname, "uploads", roomId);
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

  const ext = path.extname(req.file.originalname) || '.webm';
  const dateTime = getCurrentDateTimeString();
  const fileName = `${roomId}_${dateTime}${ext}`;
  const newPath = path.join(uploadDir, fileName);

  fs.renameSync(req.file.path, newPath);

  res.json({
    success: true,
    filename: fileName,
    originalname: req.file.originalname,
    path: `/uploads/${roomId}/${fileName}`
  });
});

app.get("/api/recordings", memberOfQueryRoom, (req, res) => {
  const { roomId } = req.query;
  if (!roomId) return res.status(400).json({ error: "roomId required" });

  const uploadDir = path.join(__dirname, "uploads", roomId);
  if (!fs.existsSync(uploadDir)) return res.json([]);

  fs.readdir(uploadDir, (err, files) => {
    if (err) return res.status(500).json({ error: "파일 읽기 실패" });

    const recordings = files
      .filter(file => file.endsWith(".webm"))
      .map(file => ({
        name: file,
        url: `/uploads/${roomId}/${file}`,
        timestamp: fs.statSync(path.join(uploadDir, file)).mtime,
      }))
      .sort((a, b) => b.timestamp - a.timestamp);

    res.json(recordings);
  });
});

app.get('/download/:roomId/:filename', memberOfParamRoom, (req, res) => {
  const { roomId, filename } = req.params;
  res.download(filename, filename, { root: path.join(__dirname, 'uploads', roomId) });
});

// ⭕️ "내가 속한 그룹(방)+인원" API 완성본 ⭕️
app.get('/api/user-groups', async (req, res) => {
  const { subject_id } = req.user;

  try {
    const groups = await db.getGroupsWithMemberCountBySubjectId(subject_id);

    const groupsWithActiveAndCount = groups.map(group => {
      const groupIdStr = String(group.group_id);
      const isActive = rooms.has(groupIdStr);
      const currentParticipants = isActive ? rooms.get(groupIdStr).peers.size : 0;

      return {
        ...group,
        isActive,               // bool: 방 생성되어 활성화 여부
        current_participants: currentParticipants,  // 현재 접속중 참가자 수
      };
    });

    res.json(groupsWithActiveAndCount);
  } catch (e) {
    console.error('[API][user-groups] DB 오류:', e);
    res.status(500).json({ error: "DB 오류" });
  }
});
app.get('/api/group-name', memberOfQueryGroup, async (req, res) => {
  const groupId = req.query.groupId;
  if (!groupId) return res.status(400).json({ error: "groupId is required" });

  try {
    const name = await db.getGroupNameById(groupId);
    if (name) {
      res.json({ groupId, name });
    } else {
      res.status(404).json({ error: "Group not found" });
    }
  } catch (err) {
    console.error('[API][group-name] DB 오류:', err);
    res.status(500).json({ error: "DB 오류" });
  }
});

// Express 예시
app.get('/api/room-participants', memberOfQueryGroup, (req, res) => {
  const { groupId } = req.query;
  if (!groupId) return res.status(400).json({ error: "groupId is required" });

  // rooms는 서버에 있는 Map: rooms.get(groupId) => room 객체
  const room = rooms.get(groupId);
  if (!room) return res.status(404).json({ error: "Room not found" });

  const peers = room.peers; // Map<peerId, peerData>
  const participants = Array.from(peers.entries()).map(([peerId, peer]) => ({
    peerId,
    nickname: peer.nickname
  }));
  res.json({ participants });
});


const io = socketIo(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
    credentials: true
  },
  // WebSocket 연결에는 CORS가 적용되지 않아 직접 확인한다
  allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin))
});
io.use(socketAuth);

const client = new speech.SpeechClient({
  keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS
});

let mainWorker, recordWorker;
const rooms = new Map();
const tmpDir = path.join(__dirname, "tmp");

try {
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
    console.log(`[폴더 생성] ${tmpDir}`);
  }
} catch (err) { 
  console.error(`[폴더 생성 실패] ${tmpDir}:`, err.message);
  process.exit(1);
}

const SAMPLE_RATE = 48000;
const STT_RATE = 16000;
const CHANNELS = 2;
const AUDIO_PT = 111;

const dependencies = {
  io, rooms, mainWorker: null, recordWorker: null, SAMPLE_RATE, STT_RATE,
  CHANNELS, AUDIO_PT, tmpDir, client, fs, path
};

(async () => {
  try {
    // --- Mediasoup 워커 Debug 모드로 생성 ---
    const workerSettings = {
      rtcMinPort: 20000,  // 사용할 UDP 포트 시작 번호
      rtcMaxPort: 30000,  // 끝 번호
      logLevel: 'debug',
      logTags: [
        'rtp', 'rtcp', 'srtp', 'ice', 'dtls', 'bwe',
        'consumer', 'transport', 'router'
      ]
    };

    console.log('[Mediasoup] Worker 생성 시작 (Debug 모드)');
    dependencies.mainWorker = mainWorker = await mediasoup.createWorker(workerSettings);
    dependencies.recordWorker = recordWorker = await mediasoup.createWorker(workerSettings);
    console.log('[Mediasoup] Worker 생성 완료');

    mainWorker.on("died", () => { console.error("Main worker died, exiting..."); process.exit(1); });
    recordWorker.on("died", () => { console.error("Record worker died, exiting..."); process.exit(1); });

    require("./socket-handlers")(dependencies);

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`SERVER : http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Error during mediasoup setup:", err);
    process.exit(1);
  }
})();
