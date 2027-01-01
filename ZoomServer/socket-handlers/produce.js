const { startPipeAndFFmpegRecording, stopFFmpegRecording } = require("../utils/recording");

module.exports = (socket, deps) =>
  async ({ transportId, kind, rtpParameters, roomId, peerId, type }, callback) => {
    const { rooms } = deps;

    // 디버깅: produce 요청 도착 로그
    console.log("[SERVER] produce 요청", { transportId, kind, roomId, peerId, type });
    console.log("[SERVER] 현재 rooms.keys:", Array.from(rooms.keys()));

    const room = rooms.get(roomId);
    if (!room) {
      console.error("[SERVER] produce - Room not found", roomId, Array.from(rooms.keys()));
      return callback({ error: "Room not found" });
    }

    console.log("[SERVER] room.peers.keys:", Array.from(room.peers.keys()));
    const peer = room.peers.get(peerId);
    if (!peer) {
      console.error("[SERVER] produce - Peer not found", peerId, Array.from(room.peers.keys()));
      return callback({ error: "Peer not found" });
    }

    console.log("[SERVER] peer.transports.keys:", Array.from(peer.transports.keys()));
    const nickname = peer.nickname;
    const transport = peer.transports.get(transportId);
    if (!transport) {
      console.error("[SERVER] produce - Transport not found", transportId, Array.from(peer.transports.keys()));
      return callback({ error: "Transport not found" });
    }

    try {
      // 화면 공유(type: "screen") 또는 일반 캠(type: "camera") 구분
      const producer = await transport.produce({
        kind,
        rtpParameters,
        appData: { type: type || kind }
      });
      peer.producers.set(producer.id, producer);

      if (kind === "audio") {
        try {
          await startPipeAndFFmpegRecording(room, producer, peerId, nickname, roomId, deps);
        } catch (err) {
          console.error("startPipeAndFFmpegRecording 오류:", err);
        }
        // 음성 인식을 준비하는 동안 참가자가 나간 경우
        if (producer.closed) stopFFmpegRecording(room, producer.id);
      }

      // new-producer 이벤트에 type 포함
      socket.to(roomId).emit("new-producer", {
        producerId: producer.id,
        peerId,
        kind,
        type: producer.appData.type
      });
      console.log(`Peer ${peerId} produced ${kind} with id ${producer.id} (type: ${producer.appData.type})`);

      producer.on("transportclose", () => {
        peer.producers.delete(producer.id);
        stopFFmpegRecording(room, producer.id, deps);
        console.log(`Producer ${producer.id} closed`);
      });

      callback({ producerId: producer.id });
    } catch (err) {
      console.error("Producer 생성 오류:", err);
      callback({ error: err.message });
    }
  };
