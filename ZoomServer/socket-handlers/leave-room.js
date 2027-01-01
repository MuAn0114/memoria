module.exports = (socket, deps) => ({ roomId, peerId }, callback) => {
  const { rooms } = deps;
  const room = rooms.get(roomId);
  if (!room) return callback({ error: "Room not found" });
  const peer = room.peers.get(peerId);
  if (!peer) return callback({ error: "Peer not found" });

  // transport가 닫히면 produce.js의 transportclose에서 이 참가자의 음성 인식만 종료된다
  for (const transport of peer.transports.values()) transport.close();
  for (const producer of peer.producers.values()) producer.close();
  for (const consumer of peer.consumers.values()) consumer.close();

  room.peers.delete(peerId);
  socket.leave(roomId);
  socket.to(roomId).emit("peer-left", { peerId });

  if (room.peers.size === 0) {
    rooms.delete(roomId);
  }

  console.log(`Peer ${peerId} left room ${roomId}`);
  callback({ success: true });
};
