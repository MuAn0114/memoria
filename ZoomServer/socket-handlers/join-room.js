// DB 유틸리티 함수 import
const { checkGroupExists } = require('../utils/db');
const { getMemberPermission } = require('../utils/auth');

module.exports = (socket, deps) => async ({ groupId, peerId, nickname }, callback) => {
  const { rooms, mainWorker, recordWorker, SAMPLE_RATE, CHANNELS, AUDIO_PT } = deps;
  const { subject_id } = socket.user;

  let callbackCalled = false;
  const safeCallback = (data) => {
    if (!callbackCalled) {
      callbackCalled = true;
      callback(data);
    } else {
      console.warn("⚠️ callback 중복 호출 차단됨", { peerId, groupId });
    }
  };

  if (!groupId || !peerId || !nickname) {
    console.warn("⚠️ join-room 요청에 필수 데이터 누락:", { groupId, peerId, nickname });
    return safeCallback({ error: "groupId, peerId, and nickname are required" });
  }

  if (peerId !== socket.id) {
    return safeCallback({ error: "peerId must match the socket id" });
  }

  try {
    // DB groupId 유효성 체크
    const groupExistsInDb = await checkGroupExists(groupId);
    if (!groupExistsInDb) {
      console.error(`[SERVER][join-room] DB에 존재하지 않는 그룹 ID: ${groupId}`);
      return safeCallback({ error: `Group with id '${groupId}' does not exist.` });
    }

    // permission 조회
    const permission = await getMemberPermission(groupId, subject_id);
    console.log(`[SERVER][join-room] subject_id: ${subject_id}, permission: ${permission}`);
    if (permission === null) {
      return safeCallback({ error: "그룹 멤버만 입장할 수 있습니다." });
    }

    // 방 Get-or-Create
    let room = rooms.get(groupId);
    if (!room) {
      console.log(`[SERVER][join-room] 방 생성: ${groupId}`);

      const audioChannels = CHANNELS === 2 ? 2 : 1;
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

      room = {
        mainRouter,
        recordRouter,
        peers: new Map(),
        chatHistory: [],
        recorders: new Map(),
        presenterId: null,
        presenterNickname: null
      };
      rooms.set(groupId, room);
      console.log(`[SERVER][join-room] Room(${groupId}) 생성 완료`);
    }

    const peers = room.peers;

    // 중복 peerId 처리
    if (peers.has(peerId)) {
      console.warn(`⚠️ 중복 peerId(${peerId}) 발견, 기존 정보 삭제`);
      const oldPeer = peers.get(peerId);
      for (const transport of oldPeer.transports.values()) {
        if (!transport.closed) await transport.close();
      }
      peers.delete(peerId);
    }

    // peer 등록
    peers.set(peerId, {
      transports: new Map(),
      producers: new Map(),
      consumers: new Map(),
      rtpCapabilities: null,
      socketId: socket.id,
      nickname,
      subject_id,
      permission
    });

    // permission === 1 이면 발표자 할당
    if (permission === 1) {
      room.presenterId = peerId;
      room.presenterNickname = nickname;
      console.log(`[SERVER][join-room] 발표자 지정: ${peerId} (${nickname})`);
    }

    socket.peerId = peerId;
    await socket.join(groupId);
    console.log(`📥 소켓(${socket.id}) → 방(${groupId}) 참가 완료`);

    const listenAddress = { ip: "0.0.0.0", announcedAddress: process.env.MEDIASOUP_ANNOUNCED_IP };
    const transportOptions = {
      listenInfos: [
        { protocol: "udp", ...listenAddress },
        { protocol: "tcp", ...listenAddress }
      ],
      preferUdp: true,
      initialAvailableOutgoingBitrate: 1000000,
      enableSctp: true
    };

    const sendTransport = await room.mainRouter.createWebRtcTransport(transportOptions);
    const recvTransport = await room.mainRouter.createWebRtcTransport(transportOptions);

    const peer = peers.get(peerId);
    peer.transports.set(sendTransport.id, sendTransport);
    peer.transports.set(recvTransport.id, recvTransport);

    console.log(`✅ WebRTC Transport 생성 완료: sendTransportId=${sendTransport.id}, recvTransportId=${recvTransport.id}`);

    safeCallback({
      rtpCapabilities: room.mainRouter.rtpCapabilities,
      sendTransportOptions: {
        id: sendTransport.id,
        iceParameters: sendTransport.iceParameters,
        iceCandidates: sendTransport.iceCandidates,
        dtlsParameters: sendTransport.dtlsParameters
      },
      recvTransportOptions: {
        id: recvTransport.id,
        iceParameters: recvTransport.iceParameters,
        iceCandidates: recvTransport.iceCandidates,
        dtlsParameters: recvTransport.dtlsParameters
      },
      peerIds: Array.from(peers.keys()),
      existingProducers: Array.from(peers.values()).flatMap(p =>
        Array.from(p.producers.values()).map(producer => ({
          producerId: producer.id,
          peerId: Array.from(peers.entries()).find(([_, val]) => val.socketId === p.socketId)?.[0],
          kind: producer.kind,
          type: producer.appData?.type || producer.kind
        }))
      ),
      chatHistory: room.chatHistory || [],
      peerNicknames: Object.fromEntries(
        Array.from(peers.entries()).map(([id, p]) => [id, p.nickname])
      ),
      presenterId: room.presenterId || null,
      presenterNickname: room.presenterNickname || null,
      yourPermission: permission || null
    });

    socket.to(groupId).emit("new-peer", { peerId, nickname });
    console.log(`🎉 Peer(${peerId}, ${nickname}) 입장 완료, Room(${groupId})`);

  } catch (err) {
    console.error("❗ join-room 처리 중 에러:", err);
    safeCallback({ error: err.message || "An unknown error occurred during join-room" });
  }
};
