// 텍스트에서 공백을 제외한 글자수를 세는 함수
function countCharsNoSpace(text) {
  // text가 null/undefined면 빈 문자열로 처리하고, 모든 공백(\s)을 제거한 후 길이 반환
  return (text || '').replace(/\s/g, '').length;
}

// 공백 제외 글자수 기준으로 샘플 구간을 제거하는 함수
function removeSampleByCharCountNoSpace(segments, sampleScript, speakerCount) {
  // 샘플 대본의 공백 제외 글자수에 화자 수를 곱해서 총 샘플 글자수 계산
  const totalSampleChars = countCharsNoSpace(sampleScript) * speakerCount;
  // 현재까지 누적된 글자수를 저장할 변수
  let charCount = 0;
  // 잘라낼 위치의 인덱스를 저장할 변수
  let cutIndex = 0;
  
  // 모든 segment를 순회하면서 글자수 누적
  for (let i = 0; i < segments.length; i++) {
    // 현재 segment의 텍스트 (없으면 빈 문자열)
    const segText = segments[i].text || '';
    // 현재 segment의 공백 제외 글자수를 누적 글자수에 추가
    charCount += countCharsNoSpace(segText);
    // 누적 글자수가 총 샘플 글자수 이상이 되면
    if (charCount >= totalSampleChars) {
      // 다음 인덱스를 잘라낼 위치로 설정 (현재 segment 다음부터 남김)
      cutIndex = i + 1;
      // 반복문 종료
      break;
    }
  }
  // cutIndex부터 끝까지의 segment들만 반환 (샘플 구간 제거됨)
  return segments.slice(cutIndex);
}

// 함수들을 외부에서 사용할 수 있도록 내보내기
module.exports = {
  countCharsNoSpace,
  removeSampleByCharCountNoSpace
};
