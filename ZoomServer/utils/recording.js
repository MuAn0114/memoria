const { fork } = require("child_process");
const dgram = require("dgram");
const fs = require("fs");
const path = require("path");
const { createNote, appendToNote } = require("./db");

const SERVER_INTERNAL_IP = "127.0.0.1";
const PORT_RANGE_START = 20000;
const PORT_RANGE_END = 30000;

async function getFreePortInRange() {
  return new Promise((resolve, reject) => {
    const port = () => Math.floor(Math.random() * (PORT_RANGE_END - PORT_RANGE_START + 1)) + PORT_RANGE_START;
    const tryBind = (attempts = 0) => {
      if (attempts > 100) return reject(new Error("Port not found"));
      const p = port();
      const sock = dgram.createSocket("udp4");
      sock.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
          sock.close();
          tryBind(attempts + 1);
        } else reject(err);
      });
      sock.bind(p, () => { sock.close(); resolve(p); });
    };
    tryBind();
  });
}

async function startPipeAndFFmpegRecording(room, producer, peerId, nickname, roomId, deps) {
  const { io, SAMPLE_RATE, STT_RATE, CHANNELS, tmpDir } = deps;

  const dateStr = new Date().toISOString().slice(0, 10);
  const baseFile = `${roomId}_${dateStr}_${producer.id}`;
  const filePath = path.join(tmpDir, `${baseFile}.wav`);
  const sdpPath = path.join(tmpDir, `${baseFile}.sdp`);
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  const { pipeProducer } = await room.mainRouter.pipeToRouter({
    producerId: producer.id, router: room.recordRouter
  });
  if (!pipeProducer) return;

  const rtpPort = await getFreePortInRange();
  let rtcpPort;
  do { rtcpPort = await getFreePortInRange(); } while (rtcpPort === rtpPort);

  const transport = await room.recordRouter.createPlainTransport({
    listenInfo: { protocol: "udp", ip: SERVER_INTERNAL_IP },
    rtcpListenInfo: { protocol: "udp", ip: SERVER_INTERNAL_IP },
    rtcpMux: false, comedia: false
  });
  await transport.connect({ ip: SERVER_INTERNAL_IP, port: rtpPort, rtcpPort });
  const consumer = await transport.consume({
    producerId: pipeProducer.id, rtpCapabilities: room.recordRouter.rtpCapabilities, paused: false
  });
  if (consumer.paused) await consumer.resume();

  const sdpData = `v=0
o=- 0 0 IN IP4 ${SERVER_INTERNAL_IP}
s=FFmpeg
c=IN IP4 ${SERVER_INTERNAL_IP}
t=0 0
m=audio ${rtpPort} RTP/AVP 111
a=rtpmap:111 opus/48000/2
a=recvonly
a=rtcp:${rtcpPort}
`;
  fs.writeFileSync(sdpPath, sdpData);

  const worker = fork(path.join(__dirname, "stt_worker.js"), {
    env: {
      ...process.env,
      GOOGLE_APPLICATION_CREDENTIALS:
        process.env.GOOGLE_APPLICATION_CREDENTIALS,
    },
  });

  worker.on("message", async (msg) => {
    if (msg.type === "stt") {
      io.to(roomId).emit("stt-result", {
        producerId: producer.id,
        transcript: msg.transcript,
        isFinal: msg.isFinal,
        peerNickname: msg.nickname
      });
      if (msg.isFinal && msg.transcript.trim()) {
        const formattedLine = `${msg.nickname}: ${msg.transcript.trim()}\n`;
        if (room.currentNoteId) {
          await appendToNote(room.currentNoteId, formattedLine);
        } else {
          room.currentNoteId = await createNote(roomId, formattedLine);
        }
      }
    } else if (msg.type === "error") {
      console.error(`[STT Worker Error] code=${msg.code} msg=${msg.err}`);
    }
  });

  worker.send({
    action: "start",
    sdpPath, filePath,
    SAMPLE_RATE, STT_RATE, CHANNELS,
    clientConfig: { encoding: "LINEAR16", sampleRateHertz: STT_RATE, languageCode: "ko-KR" },
    roomMeta: { roomId, producerId: producer.id, nickname }
  });

  producer.on("close", () => stopFFmpegRecording(room, producer.id));
  room.recorders.set(producer.id, { worker, transport, consumer, pipeProducer });
}

function stopFFmpegRecording(room, producerId) {
  const rec = room.recorders.get(producerId);
  if (rec) {
    rec.consumer?.close();
    rec.transport?.close();
    rec.pipeProducer?.close();
    if (rec.worker) rec.worker.send({ action: "stop" });
    setTimeout(() => rec.worker?.kill(), 500);
    room.recorders.delete(producerId);
  }
}

module.exports = { startPipeAndFFmpegRecording, stopFFmpegRecording };
