module.exports = (socket, deps) => ({ roomId, peerId }) => {
  // io 인스턴스가 deps에 있다고 가정 (deps.io)
  const io = deps.io;

  // 모든 소켓을 순회하며 peerId가 일치하는 소켓을 찾아 force-mute 전송
  for (const [id, s] of io.of("/").sockets) {
    if (s.peerId === peerId) {
      s.emit("force-mute");
      break;
    }
  }
};