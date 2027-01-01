# Memoria

실시간 공동 편집 노트에 화상회의, 음성 기록(STT), AI 요약을 결합한 협업 서비스입니다.
대학교 3학년 때 진행한 프로젝트입니다.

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
- 화상회의, 채팅, 화이트보드, 발표 자료 공유
- 회의 음성의 텍스트 변환과 화자 분리
- Gemini 기반 요약, 키워드 추출, 번역, 채팅

## 환경 변수

비밀값은 저장소에 없으며, 각 서버 폴더의 `.env`에 설정합니다.

- 공통: `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`
- `server1`: `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `SALT_ROUNDS`, `GEMINI_API_KEY`, `EMAIL_USER`, `EMAIL_PASS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `KAKAO_RESTAPI_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`
- `ZoomServer`: `GOOGLE_APPLICATION_CREDENTIALS`, `MEDIASOUP_ANNOUNCED_IP`
- `STTserver`: `ACCESS_TOKEN_SECRET`, `GOOGLE_CREDENTIAL_PATH`, `GCS_BUCKET`, `CLOVA_INVOKE_URL`, `CLOVA_SECRET_KEY`

## 참고

코드 열람용 저장소입니다. DB 스키마와 프론트엔드의 `public/` 폴더가 포함되어 있지 않아 그대로 실행되지는 않습니다.
