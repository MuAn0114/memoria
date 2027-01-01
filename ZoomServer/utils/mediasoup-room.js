const { SAMPLE_RATE, CHANNELS, AUDIO_PT } = require("./config"); // 환경설정 상수 가져오기

async function createRoomRoutersWithRecorder(mainWorker, recordWorker, roomId) {
  const audioChannels = CHANNELS === 2 ? 2 : 1;

  // 메인 라우터 (WebRTC용)
  const mainRouter = await mainWorker.createRouter({
    mediaCodecs: [
      {
        kind: "audio",
        mimeType: "audio/opus",
        clockRate: SAMPLE_RATE,
        channels: audioChannels,
        preferredPayloadType: AUDIO_PT,
        parameters: { minptime: 10, useinbandfec: 1 },
      },
      {
        kind: "video",
        mimeType: "video/VP8",
        clockRate: 90000,
      },
    ],
  });

  // 녹음용 라우터 (recordWorker)
  const recordRouter = await recordWorker.createRouter({
    mediaCodecs: [
      {
        kind: "audio",
        mimeType: "audio/opus",
        clockRate: SAMPLE_RATE,
        channels: audioChannels,
        preferredPayloadType: AUDIO_PT,
        parameters: { minptime: 10, useinbandfec: 1 },
      },
    ],
  });

  return { mainRouter, recordRouter };
}

module.exports = {
  createRoomRoutersWithRecorder,
};
