module.exports = (socket, deps) => ({ roomId }) => {
  socket.to(roomId).emit("slide-close");
};