// Google Cloud Speech-to-Text 클라이언트 모듈
const { SpeechClient } = require('@google-cloud/speech');
// Google Cloud Storage 모듈
const { Storage } = require('@google-cloud/storage');
// HTTP 요청을 위한 axios 모듈
const axios = require('axios');
// multipart/form-data 요청을 위한 FormData 모듈
const FormData = require('form-data');
// 파일 시스템 조작을 위한 Node.js 내장 모듈
const fs = require('fs');
// 파일 경로 처리를 위한 Node.js 내장 모듈
const path = require('path');
// 오디오 처리 서비스 모듈
const audioService = require('./AudioService');
// 로깅을 위한 logger 모듈 
const logger = require('../Utils/logger');

// Google Cloud 인증 파일 경로
const GOOGLE_CREDENTIAL_PATH = process.env.GOOGLE_CREDENTIAL_PATH || 'C:/Users/bit/Desktop/Project/GoogleSTT.json';
// Google Cloud Storage 버킷 이름
const GCS_BUCKET = process.env.GCS_BUCKET || 'memoria-speaker';
// CLOVA Speech API 엔드포인트 URL
const CLOVA_INVOKE_URL = process.env.CLOVA_INVOKE_URL;
// CLOVA Speech API 인증 키
const CLOVA_SECRET_KEY = process.env.CLOVA_SECRET_KEY;

// Google Cloud 인증 정보를 환경변수로 설정
process.env.GOOGLE_APPLICATION_CREDENTIALS = GOOGLE_CREDENTIAL_PATH;

// 로컬 파일을 Google Cloud Storage에 업로드하는 함수
async function uploadToGCS(localPath) {
  // Google Cloud Storage 클라이언트 생성
  const storage = new Storage();
  // 지정된 버킷 선택
  const bucket = storage.bucket(GCS_BUCKET);
  // 로컬 파일의 파일명만 추출
  const filename = path.basename(localPath);
  // 파일을 GCS에 업로드 (destination: 업로드될 파일명)
  await bucket.upload(localPath, { destination: filename });
  // 업로드 완료 로그 출력
  logger.info('GCS 업로드 완료: ' + filename);
  // GCS URI 형태로 반환 (gs://버킷명/파일명)
  return `gs://${GCS_BUCKET}/${filename}`;
}

// Google STT를 사용해 오디오 파일을 텍스트로 변환하는 함수
async function googleTranscribe(audioPath) {
  // Google Speech 클라이언트 생성
  const client = new SpeechClient();
  // 파일 크기 정보 가져오기
  const stat = fs.statSync(audioPath);
  // 파일 크기를 MB 단위로 변환
  const fileSizeMB = stat.size / (1024 * 1024);
  // 오디오 파일의 재생 시간(초) 측정
  const duration = await audioService.getAudioDuration(audioPath);
  // Google STT 설정 객체
  const config = {
    encoding: 'LINEAR16', // 오디오 인코딩 형식
    sampleRateHertz: 16000, // 샘플링 레이트 16kHz
    languageCode: 'ko-KR', // 언어 설정 (한국어)
    enableSpeakerDiarization: true, // 화자 분리 기능 활성화
    diarizationSpeakerCount: 2, // 예상 화자 수
    model: 'video', // 비디오용 모델 사용 (더 정확한 인식)
    enableWordTimeOffsets: true // 단어별 시간 정보 포함
  };
  // STT 요청 정보 로그 출력
  logger.info(`Google STT 요청: duration=${duration}s, size=${fileSizeMB}MB`);
  
  // 파일이 60초 이하이고 10MB 이하면 동기 처리
  if (duration <= 60 && fileSizeMB <= 10) {
    // 파일을 메모리로 읽어서 base64로 인코딩
    const file = fs.readFileSync(audioPath);
    const audio = { content: file.toString('base64') };
    // 동기 STT 요청 실행
    const [response] = await client.recognize({ audio, config });
    // 응답 결과 로그 출력
    logger.info('Google STT 동기 응답: ' + JSON.stringify(response));
    return response;
  } else {
    // 파일이 크면 GCS에 업로드 후 비동기 처리
    const gcsUri = await uploadToGCS(audioPath);
    const audio = { uri: gcsUri };
    // 비동기 STT 요청 시작 (Long Running Operation)
    const [operation] = await client.longRunningRecognize({ config, audio });
    // 작업 완료까지 대기하고 결과 받기
    const [response] = await operation.promise();
    // 응답 결과 로그 출력
    logger.info('Google STT 비동기 응답: ' + JSON.stringify(response));
    return response;
  }
}

// CLOVA STT를 사용해 오디오 파일을 텍스트로 변환하는 함수
async function clovaTranscribe(audioPath) {
  // multipart/form-data 형태의 요청 데이터 생성
  const formData = new FormData();
  // 오디오 파일을 스트림으로 추가
  formData.append('media', fs.createReadStream(audioPath));
  // STT 설정 파라미터를 JSON으로 추가
  formData.append(
    'params',
    Buffer.from(JSON.stringify({
      language: 'ko-KR', // 언어 설정 (한국어)
      completion: 'sync', // 동기 처리
      wordAlignment: true, // 단어별 시간 정보 포함
      fullText: true, // 전체 텍스트 반환
      diarization: { enable: true, speakerCountMin: 2, speakerCountMax: 4 }, // 화자 분리 설정
      sed: { enable: true }, // 음성 구간 탐지 활성화
    }), 'utf-8'),
    { contentType: 'application/json' } // Content-Type 명시
  );
  // HTTP 요청 헤더 설정
  const headers = {
    ...formData.getHeaders(), // FormData의 기본 헤더 포함
    'Accept': 'application/json;UTF-8', // 응답 형식 지정
    'X-CLOVASPEECH-API-KEY': CLOVA_SECRET_KEY, // CLOVA API 인증 키
  };
  // CLOVA STT API에 POST 요청 전송
  const response = await axios.post(
    `${CLOVA_INVOKE_URL}/recognizer/upload`,
    formData,
    { headers }
  );
  // 응답 결과 로그 출력
  logger.info('CLOVA 응답: ' + JSON.stringify(response.data));
  // 응답 데이터 반환
  return response.data;
}

// Google STT 응답에서 단어의 시작 시간을 초 단위로 변환하는 함수
function getStartSec(word) {
  // 단어에 시작 시간 정보가 있는지 확인
  if (word.startTime) {
    // 시작 시간이 문자열 형태면 숫자로 변환
    if (typeof word.startTime === 'string') return parseFloat(word.startTime);
    // 객체 형태면 seconds와 nanos를 합쳐서 초 단위로 변환
    return Number(word.startTime.seconds || 0) + (word.startTime.nanos || 0) / 1e9;
  }
  // 시간 정보가 없으면 0 반환
  return 0;
}

// Google STT 응답을 segment 배열로 파싱하는 함수
function parseGoogleSegments(response) {
  // 결과를 저장할 segment 배열
  let segments = [];
  // 응답에 results가 없으면 빈 배열 반환
  if (!response.results) return segments;
  
  // 각 result를 순회하며 처리
  for (const result of response.results) {
    // 첫 번째 대안(alternative) 선택
    const alt = result.alternatives?.[0];
    // 대안이 없으면 다음 result로 넘어감
    if (!alt) continue;
    
    // 단어별 정보가 있고 배열이 비어있지 않으면
    if (alt.words && alt.words.length > 0) {
      // 첫 번째 단어의 화자 태그로 초기화
      let currentSpeaker = alt.words[0].speakerTag;
      // 현재 화자의 텍스트를 누적할 변수
      let currentText = '';
      // 현재 segment의 시작 시간
      let currentStart = getStartSec(alt.words[0]);
      
      // 모든 단어를 순회하며 화자별로 그룹화
      for (let i = 0; i < alt.words.length; i++) {
        const word = alt.words[i];
        const wordSpeaker = word.speakerTag;
        
        // 화자가 바뀌면 이전 화자의 segment를 저장하고 새 화자로 전환
        if (wordSpeaker !== currentSpeaker) {
          segments.push({
            label: String(currentSpeaker), // 화자 ID를 문자열로 변환
            text: currentText.trim(), // 앞뒤 공백 제거
            start: currentStart // 시작 시간
          });
          // 새 화자 정보로 초기화
          currentSpeaker = wordSpeaker;
          currentText = word.word;
          currentStart = getStartSec(word);
        } else {
          // 같은 화자면 텍스트에 단어 추가 (공백으로 구분)
          currentText += (currentText ? ' ' : '') + word.word;
        }
      }
      // 마지막 화자의 segment 저장
      if (currentText) {
        segments.push({
          label: String(currentSpeaker),
          text: currentText.trim(),
          start: currentStart
        });
      }
    } else if (alt.transcript) {
      // 단어별 정보가 없고 전체 transcript만 있으면 하나의 segment로 저장
      segments.push({
        label: 'All', // 모든 화자를 포함하는 segment
        text: alt.transcript,
        start: 0
      });
    }
  }
  return segments;
}

// CLOVA STT 응답을 segment 배열로 파싱하는 함수
function parseClovaSegments(data) {
  // data.segments 배열을 순회하며 각 segment를 표준 형태로 변환
  return (data.segments || []).map(seg => ({
    label: String(seg.speaker?.label || 'Unknown'), // 화자 라벨 (없으면 'Unknown')
    text: seg.text || '', // 텍스트 (없으면 빈 문자열)
    start: typeof seg.start === 'number' ? seg.start : parseFloat(seg.start || '0'), // 시작 시간 (숫자로 변환)
    end: typeof seg.end === 'number' ? seg.end : parseFloat(seg.end || '0') // 종료 시간 (숫자로 변환)
  }));
}

// 모든 함수를 외부에서 사용할 수 있도록 내보내기
module.exports = {
  googleTranscribe,
  clovaTranscribe,
  parseGoogleSegments,
  parseClovaSegments
};
