// peer-media-state.js
module.exports = (socket, deps) => ({ roomId, peerId, micOn, screenOn }) => {
  const { io, rooms } = deps;
  // 해당 peer의 상태를 갱신
  const room = rooms.get(roomId);
  if (room && room.peers.has(peerId)) {
    const peer = room.peers.get(peerId);
    peer.micOn = micOn;
    peer.screenOn = screenOn;
    // 모든 방 참가자에게 이 peer의 미디어 상태 변경 broadcast
    io.to(roomId).emit("peer-media-state", {
      peerId,
      micOn,
      screenOn
    });
  }
};
