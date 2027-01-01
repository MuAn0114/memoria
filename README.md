# Memoria

실시간 공동 편집 노트에 화상회의, 음성 기록(STT), AI 요약을 결합한 협업 서비스입니다.

| 항목 | 내용 |
|---|---|
| 기간 | 2025년 여름 (대학교 3학년 1학기 종강 무렵 ~ 여름학기) |
| 팀 | 5명 |
| 담당 | 화상회의 전체 (미디어 서버, React 화면) |

## 구성

| 폴더 | 역할 | 주요 기술 |
|---|---|---|
| `memoriareact` | 웹 프론트엔드 | React, Slate, Yjs, mediasoup-client |
| `server1` | 인증, 노트·그룹 API, 실시간 동기화, AI 기능 | Express, MariaDB, ShareDB, Socket.IO, Passport, Gemini |
| `ZoomServer` | 화상회의, 녹음, 실시간 음성 인식 | mediasoup, Socket.IO, FFmpeg, Google Speech-to-Text |
| `STTserver` | 녹음 파일의 화자 분리 및 텍스트 변환 | Express, CLOVA Speech, Google Speech-to-Text |

## 주요 기능

- 로컬 계정 및 Google·Kakao·Naver 로그인, JWT 인증
- 그룹 단위 노트 공유와 멤버 권한 관리
- 노트 공동 편집, 노트 관계 그래프(2D/3D)
- 화상회의, 채팅, 화면 공유, 발표 자료 공유와 슬라이드 판서
- 회의 음성의 텍스트 변환과 화자 분리
- Gemini 기반 요약, 키워드 추출, 번역, 채팅

## 담당 파트: 화상회의 (서버 + UI 전체)

[MuAn0114](https://github.com/MuAn0114)이 화상회의 기능의 미디어 서버와 React 화면을 모두 맡았습니다.
코드: [`ZoomServer`](ZoomServer), [`memoriareact/src/Components/Hwasang`](memoriareact/src/Components/Hwasang)

```mermaid
flowchart LR
  A[참가자 브라우저<br/>mediasoup-client] <-->|WebRTC 음성·영상| B[mainRouter<br/>mediasoup SFU]
  A <-->|Socket.IO 시그널링·채팅·판서| S[Node.js 서버]
  B -->|pipeToRouter 음성| C[recordRouter<br/>별도 워커]
  C -->|RTP| D[FFmpeg<br/>PCM 변환]
  D --> E[Google STT<br/>스트리밍 인식]
  E -->|중간·확정 결과| S
  S -->|확정 문장| F[(MariaDB<br/>회의록 노트)]
```

### 구현 내용

- **다자간 음성·영상·화면 공유**: mediasoup 기반 SFU 서버와 Socket.IO 시그널링 구현. 마이크가 없으면 듣기 전용으로 입장
- **실시간 자막과 자동 회의록**: 참가자별 음성을 인식해 자막으로 보여주고, 확정된 문장은 `이름: 내용` 형식으로 그룹 노트에 저장
- **발표 자료 공유**: PPT·PDF를 LibreOffice와 pdftoppm으로 PNG로 변환하고, 슬라이드 넘김을 참가자 화면에 동기화
- **슬라이드 판서**: Fabric.js로 펜·텍스트 추가와 삭제를 객체 ID 기준으로 동기화
- **회의 진행**: 채팅과 이전 대화 표시, 참가자별 마이크·화면 공유 상태 표시, 발표자의 참가자 음소거
- **접근 제어**: JWT 쿠키로 로그인을 확인하고, 그룹 멤버만 회의 입장과 녹화 조회 허용
- **녹화**: 브라우저에서 화면을 녹화해 서버에 올리고 방별 목록에서 재생
- **회의 UI**: 그룹별 접속 인원이 보이는 입장 화면, 갤러리·발표 화면 전환, 집중 모드

### 설계 포인트

- **회의와 음성 인식 분리**: 음성 인식용 라우터를 별도 mediasoup 워커에 두고, FFmpeg과 STT는 참가자 음성마다 자식 프로세스에서 실행
- **음성 인식 재연결**: STT 스트림이 시간 제한 등 특정 오류로 끊기면 300ms 뒤 새 스트림으로 다시 연결

## 환경 변수

비밀값은 저장소에 없으며, 각 서버 폴더의 `.env`에 설정합니다.

- 공통: `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`
- `server1`: `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `SALT_ROUNDS`, `GEMINI_API_KEY`, `EMAIL_USER`, `EMAIL_PASS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `KAKAO_RESTAPI_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`
- `ZoomServer`: `ACCESS_TOKEN_SECRET`(`server1`과 같은 값), `GOOGLE_APPLICATION_CREDENTIALS`, `MEDIASOUP_ANNOUNCED_IP`
- `STTserver`: `ACCESS_TOKEN_SECRET`, `GOOGLE_CREDENTIAL_PATH`, `GCS_BUCKET`, `CLOVA_INVOKE_URL`, `CLOVA_SECRET_KEY`

## 참고

코드 열람용 저장소입니다. DB 스키마와 프론트엔드의 `public/` 폴더가 포함되어 있지 않아 그대로 실행되지는 않습니다.
