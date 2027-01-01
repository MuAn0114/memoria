module.exports = (socket, deps) => ({ roomId, peerId, nickname, message }) => {
  const { rooms, io } = deps;
  if (!roomId || !peerId || !nickname || !message) return;
  const room = rooms.get(roomId);
  if (!room) return;

  const chatMsg = {
    peerId, nickname, message, time: Date.now(),
  };

  room.chatHistory.push(chatMsg);
  io.to(roomId).emit("receive-chat-message", chatMsg);
};
