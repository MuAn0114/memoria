module.exports = (socket, deps) => async ({ transportId, dtlsParameters, roomId, peerId }, callback) => {
  const { rooms } = deps;
  const room = rooms.get(roomId);
  if (!room) return callback?.({ error: "Room not found" });
  const peer = room.peers.get(peerId);
  if (!peer) return callback?.({ error: "Peer not found" });
  const transport = peer.transports.get(transportId);
  if (!transport) return callback?.({ error: "Transport not found" });

  try {
    await transport.connect({ dtlsParameters });
    console.log(`Transport ${transportId} connected for peer ${peerId}`);
    callback?.({ success: true });
  } catch (error) {
    console.error("Error connecting transport:", error);
    callback?.({ error: error.message });
  }
};
