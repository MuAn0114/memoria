const test = require("node:test");
const assert = require("node:assert");
const jwt = require("jsonwebtoken");
const childProcess = require("child_process");

process.env.ACCESS_TOKEN_SECRET = "test-secret";

// DB 대역: alice는 5번 그룹의 발표자(1), bob은 일반 멤버(2)
const permissions = { "5:alice": 1, "5:bob": 2 };
require.cache[require.resolve("../utils/db")] = {
  exports: {
    getPermission: async (groupId, user) => permissions[`${parseInt(groupId)}:${user}`] ?? null,
    checkGroupExists: async () => true,
  },
};

const execCalls = [];
childProcess.execFile = (file, args, callback) => {
  execCalls.push([file, ...args]);
  callback(new Error("실행하지 않음"));
};

const auth = require("../utils/auth");
const { convertPptOrPdfToPng } = require("../convert");
const cookie = (user, secret = "test-secret") =>
  `accessToken_local=${jwt.sign({ subject_id: user }, secret)}`;

const request = (headers) => {
  const res = { status(code) { this.code = code; return this; }, json() {} };
  let passed = false;
  auth.requireUser({ headers }, res, () => { passed = true; });
  return passed ? 200 : res.code;
};

test("셸 명령이 섞인 확장자는 실행 전에 거부한다", async () => {
  await assert.rejects(convertPptOrPdfToPng("uploads/a", 'a.pdf";touch x;"'), /지원하지 않는/);
  assert.equal(execCalls.length, 0);
});

test("로그인하지 않았거나 위조·외부 출처 요청은 거부한다", () => {
  assert.equal(request({}), 401);
  assert.equal(request({ cookie: cookie("alice", "wrong") }), 401);
  assert.equal(request({ cookie: cookie("alice"), origin: "https://evil.example" }), 403);
  assert.equal(request({ cookie: cookie("alice"), origin: "https://main.memoriatest.kro.kr" }), 200);
});

test("그룹 멤버만 허용하고 경로가 섞인 그룹 번호는 거부한다", async () => {
  assert.equal(await auth.getMemberPermission("5", "alice"), 1);
  assert.equal(await auth.getMemberPermission("5", "mallory"), null);
  assert.equal(await auth.getMemberPermission("5/../6", "alice"), null);
  assert.equal(await auth.getMemberPermission(undefined, "alice"), null);
});

test("멤버가 아니면 회의에 입장할 수 없다", async () => {
  const rooms = new Map();
  const socket = { id: "m", user: { subject_id: "mallory" } };
  let result;
  await require("../socket-handlers/join-room")(socket, { rooms })(
    { groupId: "5", peerId: "m", nickname: "m", subject_id: "alice" }, (r) => { result = r; });
  assert.match(result.error, /그룹 멤버만/);
  assert.equal(rooms.size, 0);
});

test("입장하지 않은 방이나 다른 사람 이름으로 이벤트를 보낼 수 없다", () => {
  const socket = { rooms: new Set(["a", "5"]), peerId: "a" };
  const sent = (packet) => {
    let passed = false;
    auth.socketGuard(socket)(packet, () => { passed = true; });
    return passed;
  };
  assert.equal(sent(["draw-path", { roomId: "5" }]), true);
  assert.equal(sent(["draw-path", { roomId: "6" }]), false);
  assert.equal(sent(["send-chat-message", { roomId: "5", peerId: "b" }]), false);
  assert.equal(sent(["mute-peer", { roomId: "5", peerId: "b" }]), true);
  assert.equal(sent(["join-room"]), false);
});

test("발표자만 같은 방 참가자를 음소거할 수 있다", () => {
  const muted = [];
  const io = { to: (id) => ({ emit: (event) => muted.push([id, event]) }) };
  const peers = new Map([["a", { socketId: "a", permission: 1 }], ["b", { socketId: "b", permission: 2 }]]);
  const mute = (from, peerId) =>
    require("../socket-handlers/mute-peer")({ peerId: from }, { io, rooms: new Map([["5", { peers }]]) })({ roomId: "5", peerId });
  mute("b", "a");
  mute("a", "other-room-peer");
  assert.deepEqual(muted, []);
  mute("a", "b");
  assert.deepEqual(muted, [["b", "force-mute"]]);
});

for (const event of ["leave-room", "disconnect"]) {
  test(`${event}: 나간 사람의 음성 인식만 종료한다`, async () => {
    const stopped = [];
    const room = { peers: new Map(), recorders: new Map() };
    const rooms = new Map([["5", room]]);
    const socketFor = (id) => ({ id, peerId: id, leave() {}, to: () => ({ emit() {} }) });

    for (const id of ["a", "b"]) {
      // mediasoup처럼 transport가 닫히면 producer에 transportclose를 알린다
      const handlers = {};
      const producer = { id: `p-${id}`, closed: false, appData: {}, on: (e, fn) => { handlers[e] = fn; }, close() {} };
      const transport = {
        produce: async () => producer,
        close() { producer.closed = true; handlers.transportclose(); },
      };
      room.peers.set(id, {
        socketId: id, nickname: id,
        transports: new Map([["t", transport]]), producers: new Map(), consumers: new Map(),
      });
      await require("../socket-handlers/produce")(socketFor(id), { rooms })(
        { transportId: "t", kind: "video", roomId: "5", peerId: id }, () => {});
      room.recorders.set(producer.id, { transport: { close: () => stopped.push(id) } });
    }

    require(`../socket-handlers/${event}`)(socketFor("a"), { rooms })({ roomId: "5", peerId: "a" }, () => {});
    assert.deepEqual(stopped, ["a"]);
    assert.deepEqual([...room.recorders.keys()], ["p-b"]);
  });
}
