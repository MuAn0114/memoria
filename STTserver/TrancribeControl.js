// 파일 시스템 조작을 위한 Node.js 내장 모듈
const fs = require('fs');
// STT(음성인식) 관련 서비스 모듈
const sttService = require('../Services/SttService');
// 오디오 처리 관련 서비스 모듈
const audioService = require('../Services/AudioService');
// 샘플 구간 처리 관련 서비스 모듈
const sampleService = require('../Services/SampleService');
// 로깅을 위한 logger 모듈
const logger = require('../Utils/logger');

// 샘플 대본으로 사용할 고정된 문장들 배열
const fixedSamplePhrases = [
  "좋은 아침입니다. 오늘은 기분 좋은 하루가 될 것 같아요.",
  "창밖을 보니 햇살이 따뜻하게 비치고 바람도 상쾌하게 느껴집니다.",
  "아침 식사로 따뜻한 국과 밥을 먹으니 힘이 나는 것 같아요.",
  "잠시 후에는 산책을 하면서 주변 풍경을 감상해 볼까 합니다.",
  "카페에 들러서 커피 한 잔을 주문하고 조용히 책을 읽는 시간도 기대돼요.",
  "하루 동안 여러 사람과 대화를 나누고 새로운 경험을 쌓을 생각에 설렙니다.",
  "오늘도 모두 건강하고 행복한 하루 보내시길 바랍니다."
];
// 샘플 문장들을 공백으로 연결하여 하나의 긴 문자열로 만들기
const sampleScript = fixedSamplePhrases.join(' ');

// transcribe 요청을 처리하는 메인 함수 (비동기 함수)
exports.transcribe = async (req, res) => {
  // 업로드된 본문 오디오 파일 (file 필드에서 첫 번째 파일)
  const file = req.files?.file?.[0];
  // 업로드된 샘플 오디오 파일들 (sample_files 필드, 없으면 빈 배열)
  const sampleFiles = req.files?.sample_files || [];
  // 요청 본문에서 언어 설정 가져오기 (ko 또는 en)
  const lang = req.body.lang;
  // 화자명 매핑 정보를 저장할 객체 초기화
  let speakerNames = {};
  
  // JSON 형태의 화자명 정보를 파싱 (에러 발생 시 빈 객체 유지)
  try {
    speakerNames = req.body.speaker_names ? JSON.parse(req.body.speaker_names) : {};
  } catch {}
  
  // 필수 파라미터 검증: 파일과 언어가 없으면 에러 응답
  if (!file || !lang) {
    return res.status(400).json({ success: false, error: 'File and lang are required.' });
  }
  
  // 화자명 중복 검사: 같은 이름이 여러 번 사용되면 에러 응답
  const nameVals = Object.values(speakerNames);
  if (new Set(nameVals).size < nameVals.length) {
    return res.status(400).json({ success: false, error: 'Speaker names must be unique.' });
  }
  // 1. 샘플 오디오 변환 및 길이 측정 (ms 단위 누적, 무음 포함)
  // 변환된 샘플 WAV 파일들을 저장할 배열
  let sampleWavs = [];
  // 샘플 구간의 총 길이를 밀리초 단위로 누적할 변수
  let sampleTotalMs = 0;
  // 생성된 무음 파일들을 저장할 배열 (나중에 삭제하기 위함)
  let silenceWavs = [];
  // 샘플들 사이에 삽입할 무음의 길이 (2초)
  const silenceMs = 2000;

  // 각 샘플 파일을 순회하며 처리
  for (let i = 0; i < sampleFiles.length; i++) {
    // 현재 처리 중인 샘플 파일
    const sample = sampleFiles[i];
    // 변환될 WAV 파일의 경로 생성
    const tmpSampleWav = sample.path + '.wav';
    // 샘플 파일을 16kHz 모노 WAV로 변환
    await audioService.convertTo16kMonoWav(sample.path, tmpSampleWav);
    // 변환된 파일을 배열에 추가
    sampleWavs.push(tmpSampleWav);
    // 변환된 파일의 길이(초)를 측정
    const dur = await audioService.getAudioDuration(tmpSampleWav);
    // 길이를 밀리초로 변환하여 총 길이에 누적
    sampleTotalMs += Math.round(dur * 1000);
    // 마지막 샘플이 아니면 샘플들 사이에 무음 추가
    if (i < sampleFiles.length - 1) {
      // 무음 파일 경로 생성
      const silenceWav = tmpSampleWav + '.silence.wav';
      // 지정된 길이의 무음 WAV 파일 생성
      await audioService.createSilenceWav(silenceMs, silenceWav);
      // 무음 파일을 관리 배열에 추가
      silenceWavs.push(silenceWav);
      // 무음 파일을 전체 파일 목록에 추가
      sampleWavs.push(silenceWav);
      // 무음 길이를 총 길이에 누적
      sampleTotalMs += silenceMs;
    }
  }
  // 샘플이 하나라도 있으면 마지막에 무음 추가 (샘플과 본문 구분용)
  if (sampleFiles.length > 0) {
    // 마지막 무음 파일 경로 생성
    const silenceWav = sampleWavs[sampleWavs.length - 1] + '.after_samples.silence.wav';
    // 마지막 무음 파일 생성
    await audioService.createSilenceWav(silenceMs, silenceWav);
    // 무음 파일을 관리 배열에 추가
    silenceWavs.push(silenceWav);
    // 무음 파일을 전체 파일 목록에 추가
    sampleWavs.push(silenceWav);
    // 무음 길이를 총 길이에 누적
    sampleTotalMs += silenceMs;
  }

  // 2. 업로드 파일 변환
  // 본문 오디오 파일을 WAV로 변환할 경로 생성
  const tmpWav = file.path + '.wav';
  try {
    // 본문 오디오 파일을 16kHz 모노 WAV로 변환
    await audioService.convertTo16kMonoWav(file.path, tmpWav);
  } catch (e) {
    // 변환 실패 시 에러 응답 반환
    return res.status(500).json({ success: false, error: '본문 오디오 변환 실패' });
  }

  // 3. 샘플+본문 합치기
  // 모든 WAV 파일들을 하나의 배열로 합치기 (샘플들 + 본문)
  const allWavs = [...sampleWavs, tmpWav];
  // 최종 합쳐진 파일의 경로 생성
  const finalInputWav = tmpWav + '.concat.wav';
  try {
    // 모든 파일이 존재하고 크기가 0이 아닌지 검증
    for (const wav of allWavs) {
      if (!fs.existsSync(wav) || fs.statSync(wav).size === 0) {
        return res.status(500).json({ success: false, error: `파일 미존재/크기0: ${wav}` });
      }
    }
    // 모든 WAV 파일들을 하나로 합치기
    await audioService.concatWavsDemuxer(allWavs, finalInputWav);
  } catch (e) {
    // 합치기 실패 시 에러 응답 반환
    return res.status(500).json({ success: false, error: '오디오 합치기 실패' });
  }
  // 4. STT 요청 및 결과 파싱
  // STT 결과로 받을 segment들을 저장할 배열
  let segments = [];
  try {
    // 언어에 따라 다른 STT 서비스 사용
    if (lang === 'en') {
      // 영어인 경우 Google STT 사용
      const response = await sttService.googleTranscribe(finalInputWav);
      // Google STT 응답을 segment 형태로 파싱
      segments = sttService.parseGoogleSegments(response);
    } else if (lang === 'ko') {
      // 한국어인 경우 CLOVA STT 사용
      const data = await sttService.clovaTranscribe(finalInputWav);
      // CLOVA STT 응답을 segment 형태로 파싱
      segments = sttService.parseClovaSegments(data);
    } else {
      // 지원하지 않는 언어인 경우 에러 응답
      return res.status(400).json({ success: false, error: '지원하지 않는 언어입니다.' });
    }

    // --- 공백 제외 글자수 기준 샘플 구간 삭제 ---
    // 업로드된 샘플 파일 개수 (화자 수와 동일)
    const speakerCount = sampleFiles.length;
    // 샘플 구간을 글자수 기준으로 제거
    segments = sampleService.removeSampleByCharCountNoSpace(segments, sampleScript, speakerCount);

    // STT 결과가 없으면 에러 응답
    if (segments.length === 0) {
      return res.status(400).json({ success: false, error: 'STT 결과가 없습니다. 음성 품질이나 포맷을 확인하세요.' });
    }
    
    // 각 segment를 "화자명 : 텍스트" 형태로 변환
    const transcriptLines = segments.map(seg => {
      // segment의 화자 ID
      const speakerId = seg.label;
      // 화자명 매핑이 있으면 사용, 없으면 기본 형태 사용
      const name = speakerNames[speakerId] !== undefined
        ? speakerNames[speakerId]
        : `Speaker${speakerId}`;
      // "화자명 - 텍스트" 형태로 반환
      return `${name} : ${seg.text}`;
    });
    
    // 성공 응답: 변환된 텍스트를 줄바꿈으로 연결하여 반환
    return res.json({ success: true, transcript: transcriptLines.join('\n') });
  } catch (e) {
    // STT 처리 중 에러 발생 시 에러 응답
    return res.status(500).json({ success: false, error: String(e) });
  } finally {
    // 처리 완료 후 임시 파일들 정리 (성공/실패 관계없이 실행)
    // 본문 파일, 변환된 파일, 샘플 파일들, 무음 파일들, 최종 합친 파일 삭제
    [file.path, tmpWav, ...sampleWavs, ...silenceWavs, finalInputWav].forEach(p => fs.unlink(p, () => {}));
    // 업로드된 샘플 파일들도 삭제
    sampleFiles.forEach(s => fs.unlink(s.path, () => {}));
  }
};
