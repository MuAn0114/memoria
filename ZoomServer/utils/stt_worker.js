const { spawn } = require("child_process");
const speech = require("@google-cloud/speech");

process.on("message", (msg) => {
  if (msg.action === "start") {
    const { sdpPath, filePath, SAMPLE_RATE, STT_RATE, CHANNELS, clientConfig, roomMeta } = msg;
    const { nickname } = roomMeta;

    // FFmpeg 지연 최소화 옵션 적용
    const ffmpegArgs = [
  "-loglevel", "error",
  "-protocol_whitelist", "file,udp,rtp",
  "-fflags", "nobuffer",
  "-flags", "low_delay",
  "-i", sdpPath,
  "-af", "aresample=async=1:first_pts=0",
  "-map", "0:a",
  "-acodec", "pcm_s16le",
  "-ar", SAMPLE_RATE.toString(),
  "-ac", CHANNELS.toString(),
  "-y", filePath,
  "-map", "0:a",
  "-acodec", "pcm_s16le",
  "-ar", STT_RATE.toString(),
  "-ac", "1",
  "-f", "s16le",
  "-flush_packets", "1",
  "pipe:1"
];

    const ffmpeg = spawn("ffmpeg", ffmpegArgs, {
      stdio: ["ignore", "pipe", "pipe"]
    });
    ffmpeg.stderr.on("data", (data) => process.stderr.write(`[ffmpeg] ${data}`));

    // 환경변수 인증
    const client = new speech.SpeechClient();
    let sttStream;

    const startSttStream = () => {
      if (sttStream) {
        ffmpeg.stdout.unpipe(sttStream);
        try { sttStream.end(); } catch {}
      }
      sttStream = client
        .streamingRecognize({ config: clientConfig, interimResults: true })
        .on("error", (err) => {
          process.send({ type: "error", err: err.message, code: err.code });
          if ([4, 8, 11, 14].includes(err.code)) {
            setTimeout(startSttStream, 300); // 재연결 간격 단축
          }
        })
        .on("data", (data) => {
          if (data.results[0]?.alternatives[0]) {
            process.send({
              type: "stt",
              transcript: data.results[0].alternatives[0].transcript,
              isFinal: data.results[0].isFinal,
              nickname
            });
          }
        });

      ffmpeg.stdout.pipe(sttStream);
    };

    startSttStream();

    process.on("message", (m) => {
      if (m.action === "stop") {
        ffmpeg.stdout.unpipe();
        try { sttStream?.end(); } catch {}
        ffmpeg.kill("SIGTERM");
        setTimeout(() => process.exit(0), 150);
      }
    });
  }
});
