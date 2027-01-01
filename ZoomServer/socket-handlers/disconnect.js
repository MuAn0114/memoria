const { stopFFmpegRecording } = require("../utils/recording"); // 경로는 프로젝트 구조에 맞게 조정

module.exports = (socket, deps) => () => {
  const { rooms } = deps;
  console.log("Client disconnected:", socket.id);

  for (const [roomId, room] of rooms.entries()) {
    for (const [peerId, peer] of room.peers.entries()) {
      if (peer.socketId === socket.id) {
        for (const transport of peer.transports.values()) transport.close();
        for (const producer of peer.producers.values()) producer.close();
        for (const consumer of peer.consumers.values()) consumer.close();
        room.peers.delete(peerId);
        socket.to(roomId).emit("peer-left", { peerId });
        console.log(`Peer ${peerId} removed from room ${roomId}`);

        // ✅ stopFFmpegRecording을 올바른 방식으로 호출
        if (room.recorders) {
          for (const [producerId] of room.recorders) {
            stopFFmpegRecording(room, producerId, deps);
          }
        }

        if (room.peers.size === 0) {
          rooms.delete(roomId);
        }
        break;
      }
    }
  }
};
