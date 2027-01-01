module.exports = (socket, deps) => ({ roomId, index }) => {
  console.log("페이지 변경", roomId, index);
  socket.to(roomId).emit("update-slide", { roomId, index });

};
