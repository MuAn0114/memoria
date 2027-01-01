const { getMemberPermission } = require("../utils/auth");

module.exports = (socket, deps) => async ({ roomId }, callback) => {
  const { rooms, mainWorker, recordWorker, SAMPLE_RATE, CHANNELS, AUDIO_PT } = deps;

  console.log(`[SERVER][create-room] 요청 도착: roomId=${roomId}`);
  console.log(`[SERVER][create-room] 현재 rooms:`, Array.from(rooms.keys()));

  if (!roomId) {
    console.error("[SERVER][create-room] roomId is required");
    return callback({ error: "roomId is required" });
  }

  try {
    if ((await getMemberPermission(roomId, socket.user.subject_id)) === null) {
      return callback({ error: "그룹 멤버만 방을 만들 수 있습니다." });
    }
  } catch (err) {
    return callback({ error: err.message });
  }

  if (rooms.has(roomId)) {
    console.log(`[SERVER][create-room] 이미 존재하는 방: ${roomId}`);
    // 이미 존재하면 성공과 함께 roomId도 반환
    return callback({ success: true, roomId });
  }

  try {
    const audioChannels = CHANNELS === 2 ? 2 : 1;

    console.log(`[SERVER][create-room] mainRouter 생성 시작`);
    const mainRouter = await mainWorker.createRouter({
      mediaCodecs: [
        {
          kind: "audio",
          mimeType: "audio/opus",
          clockRate: SAMPLE_RATE,
          channels: audioChannels,
          preferredPayloadType: AUDIO_PT,
          parameters: { minptime: 10, useinbandfec: 1 }
        },
        { kind: "video", mimeType: "video/VP8", clockRate: 90000 }
      ]
    });
    console.log(`[SERVER][create-room] mainRouter 생성 완료`);

    console.log(`[SERVER][create-room] recordRouter 생성 시작`);
    const recordRouter = await recordWorker.createRouter({
      mediaCodecs: [
        {
          kind: "audio",
          mimeType: "audio/opus",
          clockRate: SAMPLE_RATE,
          channels: audioChannels,
          preferredPayloadType: AUDIO_PT,
          parameters: { minptime: 10, useinbandfec: 1 }
        }
      ]
    });
    console.log(`[SERVER][create-room] recordRouter 생성 완료`);

    // 라우터 생성 후 rooms에 등록
    const room = {
      mainRouter,
      recordRouter,
      peers: new Map(),
      chatHistory: [],
      recorders: new Map()
    };
    rooms.set(roomId, room);

    console.log(`[SERVER][create-room] Room(${roomId}) 라우터 생성 및 등록 완료`);
    console.log(`[SERVER][create-room] 등록 후 rooms:`, Array.from(rooms.keys()));
    callback({ success: true, roomId }); // 반드시 roomId 반환
  } catch (err) {
    console.error("[SERVER][create-room] create-room error:", err);
    callback({ error: err.message });
  }
};
