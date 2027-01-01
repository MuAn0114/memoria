const joinRoom = require("./join-room");
const createRoom = require("./createRoom"); // 추가
const connectTransport = require("./connect-transport");
const produce = require("./produce");
const consume = require("./consume");
const leaveRoom = require("./leave-room");
const disconnect = require("./disconnect");
const sendChatMessage = require("./send-chat-message");
const drawPath = require("./draw-path");
const updateSlide = require("./update-slide");
const mutePeer = require("./mute-peer");
const slideClose = require("./slide-close");
const changePresenter = require("./change-presenter");
const removepath = require("./remove-path");
const drawtext = require("./draw-text");
const { socketGuard } = require("../utils/auth");

module.exports = function(deps) {
  const { io } = deps;
  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);
    socket.use(socketGuard(socket));
    socket.on("create-room", createRoom(socket, deps));
    socket.on("join-room", joinRoom(socket, deps));
    socket.on("connect-transport", connectTransport(socket, deps));
    socket.on("produce", produce(socket, deps));
    socket.on("consume", consume(socket, deps));
    socket.on("leave-room", leaveRoom(socket, deps));
    socket.on("disconnect", disconnect(socket, deps));
    socket.on("send-chat-message", sendChatMessage(socket, deps));
    socket.on("draw-path", drawPath(socket, deps));
    socket.on("update-slide", updateSlide(socket, deps));
    socket.on("change-media-state", require("./peer-media-state")(socket, deps));
    socket.on("mute-peer", mutePeer(socket, deps));
    socket.on("slide-close", slideClose(socket));
    socket.on("change-presenter", changePresenter(socket));
    socket.on("remove-path", removepath(socket, deps));
    socket.on("draw-text", drawtext(socket, deps));
  });
};
