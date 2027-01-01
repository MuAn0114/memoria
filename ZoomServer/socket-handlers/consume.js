module.exports = (socket, deps) => async ({ transportId, producerId, roomId, peerId, rtpCapabilities }, callback) => {
  const { rooms } = deps;
  const room = rooms.get(roomId);
  if (!room) return callback({ error: "Room not found" });
  const peer = room.peers.get(peerId);
  if (!peer) return callback({ error: "Peer not found" });

  if (!room.mainRouter.canConsume({ producerId, rtpCapabilities })) {
    return callback({ error: "Cannot consume with given rtpCapabilities" });
  }

  const transport = peer.transports.get(transportId);
  if (!transport) return callback({ error: "Transport not found" });

  try {
    // 1. 해당 producer 정보 가져오기
    const producer = Array.from(peer.producers.values()).find(
      (p) => p.id === producerId
    );
    
    // 2. type 정보 추출 (없으면 kind로 대체)
    const type = producer?.appData?.type || "video"; // "screen" 또는 "camera"

    const consumer = await transport.consume({
      producerId,
      rtpCapabilities,
      paused: false,
    });

    peer.consumers.set(consumer.id, consumer);

    consumer.on("transportclose", () => {
      peer.consumers.delete(consumer.id);
    });

    consumer.on("producerclose", () => {
      peer.consumers.delete(consumer.id);
      socket.emit("producer-closed", { producerId });
    });

    // 3. 응답에 type 포함
    callback({
      consumerData: {
        id: consumer.id,
        producerId,
        kind: consumer.kind,
        rtpParameters: consumer.rtpParameters,
        type, // "screen" 또는 "camera" 추가
      },
    });
  } catch (err) {
    console.error("consume error:", err);
    callback({ error: err.message });
  }
};
