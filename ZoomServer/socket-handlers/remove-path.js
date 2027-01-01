module.exports = (socket, deps) => ({ roomId, objId, slideIndex }) => {
  const { io } = deps;
  console.log("[서버] remove-path 수신", { roomId, objId, slideIndex });
  io.in(roomId).emit("remove-path", { roomId, objId, slideIndex });
};