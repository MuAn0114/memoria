// draw-text.js (수정)
module.exports = (socket, deps) => ({ roomId, textObj, slideIndex }) => {
  console.log("[서버] draw-text 수신", { roomId, textObj, slideIndex });
  // 같은 room의 다른 클라이언트에게 텍스트 동기화 이벤트 전송
  socket.to(roomId).emit("draw-text", { roomId, textObj, slideIndex });  // <= key명 주의!
};