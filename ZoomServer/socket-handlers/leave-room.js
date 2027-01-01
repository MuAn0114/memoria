const { stopFFmpegRecording } = require("../utils/recording"); // 경로는 프로젝트 구조에 맞게 조정

module.exports = (socket, deps) => ({ roomId, peerId }, callback) => {
  const { rooms } = deps;
  const room = rooms.get(roomId);
  if (!room) return callback({ error: "Room not found" });
  const peer = room.peers.get(peerId);
  if (!peer) return callback({ error: "Peer not found" });

  for (const transport of peer.transports.values()) transport.close();
  for (const producer of peer.producers.values()) producer.close();
  for (const consumer of peer.consumers.values()) consumer.close();

  room.peers.delete(peerId);
  socket.leave(roomId);
  socket.to(roomId).emit("peer-left", { peerId });

  // ✅ stopFFmpegRecording을 올바른 방식으로 호출
  if (room.recorders) {
    for (const [producerId] of room.recorders) {
      stopFFmpegRecording(room, producerId, deps);
    }
  }

  if (room.peers.size === 0) {
    rooms.delete(roomId);
  }

  console.log(`Peer ${peerId} left room ${roomId}`);
  callback({ success: true });
};
