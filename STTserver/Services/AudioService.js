// AudioService.js
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;
const fs = require('fs');
const path = require('path');

/**
 * 오디오 파일을 16kHz 16bit 모노 WAV(PCM, 256kbps)로 변환
 */
function convertTo16kMonoWav(srcPath, outPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', srcPath,
      '-ar', '16000',         // 샘플레이트 16kHz
      '-ac', '1',             // 모노
      '-sample_fmt', 's16',   // 16bit PCM
      outPath
    ];
    const ffmpeg = spawn(ffmpegPath, args);

    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('error', err => {
      console.error('FFmpeg 프로세스 에러 (convertTo16kMonoWav):', err);
      reject(err);
    });

    ffmpeg.on('close', code => {
      if (code === 0 && fs.existsSync(outPath)) {
        resolve(outPath);
      } else {
        console.error(`FFmpeg 종료 코드 (convertTo16kMonoWav): ${code}, stderr: ${stderr}`);
        reject(new Error('ffmpeg 변환 실패'));
      }
    });
  });
}

/**
 * 오디오 파일 길이(초) 측정 (ffprobe 사용)
 */
function getAudioDuration(audioPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      audioPath
    ];
    const ffprobe = spawn(ffprobePath, args);

    let output = '';
    let stderr = '';
    ffprobe.stdout.on('data', data => { output += data.toString(); });
    ffprobe.stderr.on('data', data => { stderr += data.toString(); });

    ffprobe.on('error', err => {
      console.error('ffprobe 에러 (getAudioDuration):', err);
      reject(err);
    });

    ffprobe.on('close', code => {
      if (code !== 0) {
        console.error(`ffprobe 종료 코드 (getAudioDuration): ${code}, stderr: ${stderr}`);
        resolve(0);
        return;
      }
      const duration = parseFloat(output);
      resolve(isNaN(duration) ? 0 : duration);
    });
  });
}

/**
 * 지정된 길이(ms)의 무음 WAV 생성
 */
function createSilenceWav(ms, outPath) {
  return new Promise((resolve, reject) => {
    const sec = ms / 1000;
    const dir = path.dirname(outPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const args = [
      '-y',
      '-f', 'lavfi',
      '-i', 'anullsrc=r=16000:cl=mono',
      '-t', sec.toString(),
      outPath
    ];
    const ffmpeg = spawn(ffmpegPath, args);

    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('error', err => {
      console.error('FFmpeg 프로세스 에러 (createSilenceWav):', err);
      reject(err);
    });

    ffmpeg.on('close', code => {
      if (code === 0 && fs.existsSync(outPath)) {
        resolve(outPath);
      } else {
        console.error(`FFmpeg 종료 코드 (createSilenceWav): ${code}, stderr: ${stderr}`);
        reject(new Error('무음 wav 생성 실패'));
      }
    });
  });
}

/**
 * concat demuxer용 파일 목록 파일 생성
 */
function createConcatFileList(wavFiles, listPath) {
  const content = wavFiles.map(f => `file '${path.resolve(f)}'`).join('\n');
  fs.writeFileSync(listPath, content, 'utf-8');
}

/**
 * 여러 WAV 파일을 ffmpeg concat demuxer로 합치기
 */
function concatWavsDemuxer(wavFiles, outPath) {
  return new Promise((resolve, reject) => {
    const listPath = outPath + '.txt';
    createConcatFileList(wavFiles, listPath);

    const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outPath];
    const ffmpeg = spawn(ffmpegPath, args);

    let stderr = '';
    ffmpeg.stderr.on('data', data => { stderr += data.toString(); });

    ffmpeg.on('error', err => {
      console.error('FFmpeg 프로세스 에러 (concatWavsDemuxer):', err);
      reject(err);
    });

    ffmpeg.on('close', code => {
      try {
        fs.unlinkSync(listPath);
      } catch (e) {
        console.warn(`임시 파일 삭제 실패: ${listPath}`, e);
      }

      if (code === 0 && fs.existsSync(outPath)) {
        resolve(outPath);
      } else {
        console.error(`FFmpeg 종료 코드 (concatWavsDemuxer): ${code}, stderr: ${stderr}`);
        reject(new Error('ffmpeg concat demuxer 실패'));
      }
    });
  });
}

module.exports = {
  convertTo16kMonoWav,
  getAudioDuration,
  createSilenceWav,
  concatWavsDemuxer
};
