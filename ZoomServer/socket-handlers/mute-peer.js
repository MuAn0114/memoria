module.exports = (socket, { io, rooms }) => ({ roomId, peerId }) => {
  const room = rooms.get(roomId);
  // 발표자(permission 1)만 같은 방 참가자를 음소거할 수 있다
  if (room?.peers.get(socket.peerId)?.permission !== 1) return;
  const target = room.peers.get(peerId);
  if (target) io.to(target.socketId).emit("force-mute");
};
