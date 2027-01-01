module.exports = (socket, deps) => ({ roomId, path, slideIndex }) => {
  console.log("[서버] draw-path 수신", { roomId, path, slideIndex });
  socket.to(roomId).emit("draw-path", { roomId, path, slideIndex });
};