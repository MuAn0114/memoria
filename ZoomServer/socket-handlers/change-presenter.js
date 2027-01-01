module.exports = (socket) => ({ roomId, presenterId, presenterNickname }) => {
  socket.to(roomId).emit("presenter-changed", { presenterId, presenterNickname });
};