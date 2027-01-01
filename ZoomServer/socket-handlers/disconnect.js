module.exports = (socket, deps) => () => {
  const { rooms } = deps;
  console.log("Client disconnected:", socket.id);

  for (const [roomId, room] of rooms.entries()) {
    for (const [peerId, peer] of room.peers.entries()) {
      if (peer.socketId === socket.id) {
        // transport가 닫히면 produce.js의 transportclose에서 이 참가자의 음성 인식만 종료된다
        for (const transport of peer.transports.values()) transport.close();
        for (const producer of peer.producers.values()) producer.close();
        for (const consumer of peer.consumers.values()) consumer.close();
        room.peers.delete(peerId);
        socket.to(roomId).emit("peer-left", { peerId });
        console.log(`Peer ${peerId} removed from room ${roomId}`);

        if (room.peers.size === 0) {
          rooms.delete(roomId);
        }
        break;
      }
    }
  }
};
