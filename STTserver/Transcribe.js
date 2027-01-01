const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const sttService = require('./Services/STTService');
const audioService = require('./Services/AudioService');
const sampleService = require('./Services/SampleService');
const mariadb = require('mariadb');

// DB 연결 풀 (환경변수)
const pool = mariadb.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  connectionLimit: process.env.DB_CONN_LIMIT,
  acquireTimeout: process.env.DB_ACQUIRE_TIMEOUT,
});

const upload = multer({ dest: 'uploads/' });

const fixedSamplePhrases = [
  "좋은 아침입니다. 오늘은 기분 좋은 하루가 될 것 같아요.",
  "창밖을 보니 햇살이 따뜻하게 비치고 바람도 상쾌하게 느껴집니다.",
  "아침 식사로 따뜻한 국과 밥을 먹으니 힘이 나는 것 같아요.",
  "잠시 후에는 산책을 하면서 주변 풍경을 감상해 볼까 합니다.",
  "카페에 들러서 커피 한 잔을 주문하고 조용히 책을 읽는 시간도 기대돼요.",
  "하루 동안 여러 사람과 대화를 나누고 새로운 경험을 쌓을 생각에 설렙니다.",
  "오늘도 모두 건강하고 행복한 하루 보내시길 바랍니다."
];
const sampleScript = fixedSamplePhrases.join(' ');

router.post('/', upload.single('file'), async (req, res) => {
  const file = req.file;
  const lang = req.body.lang;

  // sample_ids: ["101", "105", ...]
  let sampleIds = [];
  if (Array.isArray(req.body.sample_ids)) sampleIds = req.body.sample_ids;
  else if (req.body.sample_ids) sampleIds = [req.body.sample_ids];

  if (!file || !lang || sampleIds.length === 0) {
    return res.status(400).json({ success: false, error: 'File, lang, and sample_ids are required.' });
  }

  // ---------- (1) DB에서 sampleIds 순서대로 name을 조회해서 번호:name 매핑 ----------
  let speakerNames = {}; // { "1": name1, "2": name2, ... }
  let sampleFilePaths = [];
  let nameArray = [];

  if (sampleIds.length > 0) {
    let conn;
    try {
      conn = await pool.getConnection();
      const placeholders = sampleIds.map(() => '?').join(',');
      const sql = `SELECT subject_id, name, VoiceFilePath AS sample_file_path FROM user WHERE subject_id IN (${placeholders})`;
      const rows = await conn.query(sql, sampleIds);

      // sampleIds의 순서대로 nameArray, sampleFilePaths 생성
      nameArray = sampleIds.map(id => {
        const found = rows.find(r => String(r.subject_id) === String(id));
        return found ? found.name : `화자${id}`;
      });
      sampleFilePaths = sampleIds.map(id => {
        const found = rows.find(r => String(r.subject_id) === String(id));
        return found ? found.sample_file_path : null;
      }).filter(Boolean);

      // speakerNames: { "1": name1, "2": name2, ... }
      nameArray.forEach((name, idx) => {
        speakerNames[(idx + 1).toString()] = name;
      });
    } catch (err) {
      return res.status(500).json({ error: '샘플 조회 실패: ' + err.message });
    } finally {
      if (conn) conn.release();
    }
  }

  // 이름 중복 체크 (동일 이름 불가)
  const nameVals = Object.values(speakerNames);
  if (new Set(nameVals).size < nameVals.length) {
    return res.status(400).json({ success: false, error: 'Speaker names must be unique.' });
  }

  // ---------- (2) WAV 변환 및 무음 추가 ----------
  let sampleWavs = [];
  let silenceWavs = [];
  const silenceMs = 2000;

  for (let i = 0; i < sampleFilePaths.length; i++) {
    let wavPath = sampleFilePaths[i];
    if (!wavPath.endsWith('.wav')) {
      const tmpWav = path.join('uploads', `tmp_${Date.now()}_${i}.wav`);
      await audioService.convertTo16kMonoWav(wavPath, tmpWav);
      wavPath = tmpWav;
    } else {
      const convertedWav = path.join('uploads', `converted_${Date.now()}_${i}.wav`);
      await audioService.convertTo16kMonoWav(wavPath, convertedWav);
      wavPath = convertedWav;
    }
    sampleWavs.push(wavPath);

    if (i < sampleFilePaths.length - 1) {
      const silenceWav = wavPath + '.silence.wav';
      await audioService.createSilenceWav(silenceMs, silenceWav);
      silenceWavs.push(silenceWav);
      sampleWavs.push(silenceWav);
    }
  }
  if (sampleFilePaths.length > 0) {
    const silenceWav = sampleWavs[sampleWavs.length - 1] + '.after_samples.silence.wav';
    await audioService.createSilenceWav(silenceMs, silenceWav);
    silenceWavs.push(silenceWav);
    sampleWavs.push(silenceWav);
  }

  // ---------- (3) 본문 오디오 변환 ----------
  const tmpWav = file.path + '.wav';
  try {
    await audioService.convertTo16kMonoWav(file.path, tmpWav);
  } catch (e) {
    return res.status(500).json({ success: false, error: '본문 오디오 변환 실패' });
  }

  // ---------- (4) 모든 WAV 합치기 ----------
  const allWavs = [...sampleWavs, tmpWav];
  const finalInputWav = tmpWav + '.concat.wav';
  try {
    for (const wav of allWavs) {
      if (!fs.existsSync(wav) || fs.statSync(wav).size === 0) {
        return res.status(500).json({ success: false, error: `파일 미존재/크기0: ${wav}` });
      }
    }
    await audioService.concatWavsDemuxer(allWavs, finalInputWav);
  } catch (e) {
    return res.status(500).json({ success: false, error: '오디오 합치기 실패' });
  }

  // ---------- (5) STT 변환 및 결과 처리 ----------
  let segments = [];
  try {
    if (lang === 'en') {
      const response = await sttService.googleTranscribe(finalInputWav);
      segments = sttService.parseGoogleSegments(response);
    } else if (lang === 'ko') {
      const data = await sttService.clovaTranscribe(finalInputWav);
      segments = sttService.parseClovaSegments(data);
    } else {
      return res.status(400).json({ success: false, error: '지원하지 않는 언어입니다.' });
    }

    segments = sampleService.removeSampleByCharCountNoSpace(
      segments,
      sampleScript,
      sampleFilePaths.length
    );

    if (segments.length === 0) {
      return res.status(400).json({ success: false, error: 'STT 결과가 없습니다. 음성 품질이나 포맷을 확인하세요.' });
    }

    // ---------- (6) label(1,2,...) → speakerNames에서 name 찾아 결과 라인 생성 ----------
    const transcriptLines = segments.map(seg => {
      const labelStr = String(seg.label);
      const name = speakerNames[labelStr] !== undefined
        ? speakerNames[labelStr]
        : `화자${labelStr}`;
      return `${name}: ${seg.text}`;
    });

    return res.json({ success: true, transcript: transcriptLines.join('\n') });

  } catch (e) {
    return res.status(500).json({ success: false, error: String(e) });
  } finally {
    // 임시 파일 삭제
    [file.path, tmpWav, ...sampleWavs, ...silenceWavs, finalInputWav].forEach(p =>
      fs.unlink(p, err => {
        if (err) console.error(`임시 파일 삭제 실패: ${p}`, err);
      })
    );
  }
});

module.exports = router;
