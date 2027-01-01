const jwt = require("jsonwebtoken");
const { getPermission } = require("./db");

// server1의 CORS 설정과 같은 프론트엔드 주소
const ALLOWED_ORIGINS = ["https://main.memoriatest.kro.kr", "http://localhost:3000"];

// 쿠키가 SameSite=None이라 다른 사이트에서 보낸 요청은 Origin으로 걸러야 한다
function isAllowedOrigin(origin) {
  return !origin || ALLOWED_ORIGINS.includes(origin);
}

function getUserFromCookie(cookieHeader = "") {
  for (const provider of ["local", "google", "kakao", "naver"]) {
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)accessToken_${provider}=([^;]+)`));
    if (!match) continue;
    try {
      return jwt.verify(match[1], process.env.ACCESS_TOKEN_SECRET, { algorithms: ["HS256"] });
    } catch {
      // 만료되었거나 위조된 토큰: 다음 provider 확인
    }
  }
  return null;
}

// 그룹 멤버면 권한 값, 아니면 null
async function getMemberPermission(groupId, subjectId) {
  // DB가 "5/../6"을 숫자 5로 변환해 비교하므로 숫자 문자열만 허용한다
  if (typeof groupId !== "string" || !/^[1-9]\d*$/.test(groupId) || !subjectId) return null;
  return getPermission(groupId, subjectId);
}

function requireUser(req, res, next) {
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ error: "허용되지 않은 출처입니다." });
  }
  req.user = getUserFromCookie(req.headers.cookie);
  if (!req.user) return res.status(401).json({ error: "로그인이 필요합니다." });
  next();
}

const requireMember = (getGroupId) => async (req, res, next) => {
  try {
    const permission = await getMemberPermission(getGroupId(req), req.user.subject_id);
    if (permission === null) return res.status(403).json({ error: "그룹 멤버가 아닙니다." });
    next();
  } catch (err) {
    next(err);
  }
};

function socketAuth(socket, next) {
  socket.user = getUserFromCookie(socket.handshake.headers.cookie);
  next(socket.user ? undefined : new Error("로그인이 필요합니다."));
}

// 입장한 방에, 본인 이름으로만 이벤트를 보낼 수 있게 한다
const socketGuard = (socket) => ([event, data, ack], next) => {
  const allowed = event === "join-room" || event === "create-room"
    ? data && typeof ack === "function"
    : data && socket.rooms.has(data.roomId) &&
      (event === "mute-peer" || !data.peerId || data.peerId === socket.peerId);
  if (allowed) return next();
  if (typeof ack === "function") ack({ error: "권한이 없습니다." });
};

module.exports = {
  ALLOWED_ORIGINS, isAllowedOrigin, getMemberPermission,
  requireUser, requireMember, socketAuth, socketGuard
};
