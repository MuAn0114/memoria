//src/routes/gemini.js

/**
 * @file gemini.js (v2 - Final Complete Version)
 * @description Gemini AI 기능을 위한 API 엔드포인트(라우터)를 정의합니다.
 *              핵심 기능인 '/generate-summary-with-keywords'가 개선된 단일 호출 함수를 사용하도록 수정되었습니다.
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');

// Configure multer for memory storage
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

// AI 기능 모듈에서 필요한 모든 함수를 가져옵니다.
const {
    generate_comprehensive_summary,
    generate_contextual_summary, // [신규] 맥락 요약 함수 추가
    verify_voice_sample, // [신규] 음성 검증 함수 추가
    generate_plain_text_analysis, // [신규] 일반 텍스트 분석 함수 추가

    // 기타 독립적인 기능 함수
    classify_text, // [신규] 텍스트 분류 함수 추가
    suggest_keywords,
    analyze_keyword_in_context,
    translate_text,
    detect_language,
    genAI, // generate-title에서 직접 사용
    PROMPTS, // generate-title에서 직접 사용
    safelyParseJsonResponse // generate-title에서 직접 사용
} = require('../AI_Gemini_Util/Gemini_func'); // 경로가 올바른지 확인하세요.

const {
    insertChatSession,  // AI 채팅 세션 생성
    insertChatMessage,  // AI 채팅 메시지 저장
    selectChatMessages, // 세션 메시지들 조회
    deleteChatSession,  // 세션 삭제
    findChatSession,
    selectAllChatSessionsForUser 
} = require('../DB');
/**
 * @route   POST /api/ai/suggest-keywords
 * @desc    텍스트 내용 기반으로 키워드 추천
 */

router.post('/chat/sessions', async (req, res) => {
    const { subjectId } = req.body; // 나중에는 토큰에서 가져오는 것이 더 안전합니다.
    if (!subjectId) {
        return res.status(400).json({ error: "사용자 ID(subjectId)가 없습니다." });
    }
    try {
        const sessions = await selectAllChatSessionsForUser({ subject_id: subjectId });
        return res.json({ sessions });
    } catch (e) {
        console.error('[/chat/sessions] Error:', e);
        return res.status(500).json({ error: `채팅 세션 목록 조회 중 오류: ${e.message}` });
    }
});

// [신규] 특정 세션의 메시지 기록 조회 API
router.post('/chat/history', async (req, res) => {
    const { noteId, groupId, subjectId } = req.body; // subjectId 추가
    if (!noteId || !groupId || !subjectId) { // subjectId 검증 추가
        return res.status(400).json({ error: "노트 ID, 그룹 ID, 사용자 ID가 모두 필요합니다." });
    }
    try {
        const session_id = await findChatSession({ note_id: noteId, group_id: groupId, subject_id: subjectId }); // subjectId 전달
        if (!session_id) {
            // 세션이 없는 것은 오류가 아니므로, 빈 배열과 null session_id를 반환합니다.
            return res.json({ messages: [], session_id: null });
        }
        const messages = await selectChatMessages({ session_id });
        return res.json({ messages, session_id });
    } catch(e) {
        console.error('[/chat/history] Error:', e);
        return res.status(500).json({ error: `채팅 기록 조회 중 오류: ${e.message}` });
    }
});

// [신규] 특정 채팅 세션 삭제 API
router.delete('/chat/session/:sessionId', async (req, res) => {
    const { sessionId } = req.params;
    const { subjectId } = req.body; // 요청자 ID를 받음

    if (!sessionId || !subjectId) {
        return res.status(400).json({ error: "삭제할 세션 ID와 사용자 ID가 없습니다." });
    }
    try {
        const result = await deleteChatSession({ session_id: sessionId, subject_id: subjectId }); // subject_id 전달
        if (!result.success || result.affectedRows === 0) { // 삭제된 행이 없는 경우도 실패 처리
            return res.status(404).json({ error: "삭제할 세션을 찾지 못했거나 권한이 없습니다." });
        }
        return res.json({ success: true, message: "세션이 삭제되었습니다." });
    } catch (e) {
        console.error('[/chat/session/:sessionId] Error:', e);
        return res.status(500).json({ error: `채팅 세션 삭제 중 오류: ${e.message}` });
    }
});



router.post('/suggest-keywords', async (req, res) => {
    const { content } = req.body;
    if (!content) {
        return res.status(400).json({ error: "내용(content)이 없습니다." });
    }
    try {
        const langResult = await detect_language(content);
        const language = langResult.success ? langResult.data : 'Korean';

        const result = await suggest_keywords(content, language);
        if (!result.success) {
            return res.status(500).json({ error: result.error });
        }
        // 언어 감지 결과를 응답에 포함하여 반환
        return res.json({ ...result.data, detectedLanguage: language });
    } catch (e) {
        console.error('[/suggest-keywords] Error:', e);
        return res.status(500).json({ error: e.message });
    }
});


/**
 * @route   POST /api/ai/generate-summary-with-keywords
 * @desc    [핵심 기능] 텍스트 내용과 선택된 키워드를 기반으로 구조화된 요약 노트 생성
 */
router.post('/generate-summary-with-keywords', async (req, res) => {
    const { content, selectedKeywords, language: langFromRequest } = req.body;
    if (!content) {
        return res.status(400).json({ error: "요약할 내용(content)이 없습니다." });
    }

    try {
        // 1. 텍스트 유형 분류
        const classificationResult = await classify_text(content);
        if (!classificationResult.success) {
            console.warn("텍스트 분류에 실패하여 기본 요약(회의록)을 실행합니다.");
        }
        const textType = classificationResult.data || 'meeting_transcript';

        // 2. 언어 감지
        const language = langFromRequest || (await detect_language(content)).data || 'Korean';

        // 3. 유형에 따라 다른 요약 함수 호출
        let result;
        if (textType === 'meeting_transcript') {
            console.log("분류 결과: 회의록. 기존 요약을 실행합니다.");
            result = await generate_comprehensive_summary(content, selectedKeywords, language);
        } else { // plain_text_article
            console.log("분류 결과: 일반 문서. 새로운 요약을 실행합니다.");
            result = await generate_plain_text_analysis(content, selectedKeywords, language);
        }

        if (!result.success) {
            return res.status(500).json({ error: result.error });
        }
        return res.json({ ...result.data, textType });

    } catch (e) {
        console.error('[/generate-summary-with-keywords] Error:', e);
        return res.status(500).json({ error: `지능형 요약 생성 중 서버 오류: ${e.message}` });
    }
});

//region analyze-keyword
/**
 * @route   POST /api/ai/analyze-keyword
 * @desc    원본 텍스트 내 특정 키워드에 대해 심층 분석 노트를 생성
 */
router.post('/analyze-keyword', async (req, res) => {
    const { original_text, keyword, language = 'Korean', speakers, source_note_title } = req.body;
    if (!original_text || !keyword) {
        return res.status(400).json({ error: "원본 텍스트(original_text) 또는 키워드(keyword)가 없습니다." });
    }

    try {
        const speaker_str = Array.isArray(speakers) ? speakers.join(', ') : '';
        
        const result = await analyze_keyword_in_context(original_text, keyword, language, speaker_str, source_note_title);

        if (!result.success) {
            return res.status(500).json({ error: result.error });
        }
        return res.json({ keyword_content: result.data });
    } catch (e) {
        console.error('[/analyze-keyword] Error:', e);
        return res.status(500).json({ error: `키워드 분석 중 서버 오류: ${e.message}` });
    }
});

/**
 * @route   POST /api/ai/generate-contextual-summary
 * @desc    [신규] 맥락을 참조하여 요약 노트를 생성
 */
router.post('/generate-contextual-summary', async (req, res) => {
    const { primary_text, reference_texts, selectedKeywords, language, referenceNoteTitles } = req.body; // referenceNoteTitles 추가
    if (!primary_text) {
        return res.status(400).json({ error: "주요 회의록 내용(primary_text)이 없습니다." });
    }

    try {
        const result = await generate_contextual_summary(primary_text, reference_texts, selectedKeywords, language, referenceNoteTitles); // referenceNoteTitles 전달

        if (!result.success) {
            return res.status(500).json({ error: result.error });
        }
        return res.json({ ...result.data, textType: 'meeting_transcript' });
    } catch (e) {
        console.error('[/generate-contextual-summary] Error:', e);
        return res.status(500).json({ error: `맥락 요약 생성 중 서버 오류: ${e.message}` });
    }
});

// region translate
/**
 * @route   POST /api/ai/translate
 * @desc    텍스트 내용과 제목을 지정된 언어로 번역
 */
router.post('/translate', async (req, res) => {
    const { content, title, target_language = 'English' } = req.body;
    if (!content && !title) {
        return res.status(400).json({ error: "번역할 내용(content) 또는 제목(title)이 없습니다." });
    }

    try {
        const promises = [];
        promises.push(translate_text(content || '', target_language));
        promises.push(title ? translate_text(title, target_language) : Promise.resolve({ success: true, data: null }));

        const [contentResult, titleResult] = await Promise.all(promises);

        if (!contentResult.success) {
            return res.status(500).json({ error: contentResult.error });
        }

        return res.json({
            translated_content: contentResult.data,
            translated_title: titleResult.success ? titleResult.data : title
        });
    } catch (e) {
        console.error('[/translate] Error:', e);
        return res.status(500).json({ error: `번역 중 서버 오류: ${e.message}` });
    }
});


// region generate-title
/**
 * @route   POST /api/ai/generate-title
 * @desc    텍스트 내용을 기반으로 창의적인 제목 3개 추천
 */
router.post('/generate-title', async (req, res) => {
    const { content } = req.body;
    if (!content) {
        return res.status(400).json({ error: "제목을 생성할 내용(content)이 없습니다." });
    }

    try {
        const langResult = await detect_language(content);
        const language = langResult.success ? langResult.data : 'Korean';

        const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
        const promptTemplate = PROMPTS.title_suggestion[language] || PROMPTS.title_suggestion['Korean'];
        const prompt = promptTemplate.replace('{text}', content);

        const result = await model.generateContent(prompt);
        const rawText = result.response.text();

        try {
            const titles = safelyParseJsonResponse(rawText);
            return res.json({ titles: Array.isArray(titles) ? titles : [String(titles)] });
        } catch (parseError) {
            console.warn("제목 생성 JSON 파싱 실패, 텍스트 분할 시도:", rawText);
            const titles = rawText.split('\n').map(t => t.trim().replace(/["\*]/g, '').replace(/^- /, '')).filter(Boolean);
            return res.json({ titles });
        }
    } catch (e) {
        console.error('[/generate-title] Error:', e);
        return res.status(500).json({ error: `AI 제목 생성 중 오류: ${e.message}` });
    }
});

function formatDateToMariaDB(datetime) {
  const date = new Date(datetime);
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

router.post(`/load-chat`, async (req, res)=>{
    const { subjectId } = req.body;
    return res.json({
        subjectId
    });
});

// region chat
/**
 * @route   POST /api/ai/chat
 * @desc    주어진 컨텍스트(노트 내용)에 대해 질문하고 답변 받기
 * [수정] 프론트엔드에서 noteId, groupId, subjectId를 받도록 로직 강화
 */
router.post('/chat', async (req, res) => {
    // [수정] noteId, groupId, subjectId 를 body에서 필수로 받습니다.
    const { question, context = '', groupId, noteId, subjectId } = req.body;

    if (!question) {
        return res.status(400).json({ error: "질문(question) 내용이 없습니다." });
    }
    // [수정] 필수 파라미터 검증 강화
    if (!subjectId || !groupId || !noteId) {
        return res.status(400).json({ error: "채팅에 필요한 정보(subjectId, groupId, noteId)가 누락되었습니다." });
    }

    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

        const [contextLangResult, questionLangResult] = await Promise.all([
            detect_language(context),
            detect_language(question)
        ]);

        const contextLanguage = contextLangResult.success ? contextLangResult.data : 'Korean';
        const questionLanguage = questionLangResult.success ? questionLangResult.data : 'Korean';

        const promptTemplate = PROMPTS.chat[contextLanguage] || PROMPTS.chat['Korean'];

        // 기존 세션 확인
        let session_id = await findChatSession({ note_id: noteId, group_id: groupId, subject_id: subjectId });

        let conversationHistory = "";

        if (session_id) {
            const previousMessages = await selectChatMessages({ session_id });
            if (previousMessages && previousMessages.length > 0){
                // 최근 N개의 메시지만 사용 (토큰 절약)
                const recentMessages = previousMessages.slice(-10);
                conversationHistory = recentMessages
                    .map(msg => `${msg.sender_type === 'user' ? '사용자' : 'AI'}: ${msg.message_text}`)
                    .join('\n');
            }
        } else {
            // 없으면 새 세션 생성
            const sessionInsertResult = await insertChatSession({
                note_id: noteId,
                group_id: groupId,
                subject_id: subjectId
            });
            session_id = sessionInsertResult.session_id;
        }
        
        // 프롬프트 구성: 대화기록 + (현재 노트 내용) + 새 질문
        const fullContext = `${conversationHistory}\n\n[참고 노트 내용]:\n${context}\n---`;

        const prompt = promptTemplate
            .replace('{context}', fullContext)
            .replace('{question}', question)
            .replace(/{question_language}/g, questionLanguage);

        const result = await model.generateContent(prompt);
        const aiAnswer = result.response.text();

        const now = formatDateToMariaDB(new Date());

        // 사용자 질문과 AI 답변을 DB에 저장
        await Promise.all([
            insertChatMessage({
                session_id,
                sender_type: 'user',
                message_text: question,
                timestamp: now,
                message_order: Date.now()
            }),
            insertChatMessage({
                session_id,
                sender_type: 'ai',
                message_text: aiAnswer,
                timestamp: now,
                message_order: Date.now() + 1
            })
        ]);

        // [수정] 프론트엔드에서 상태 관리를 편하게 하도록 session_id도 함께 반환
        return res.json({
            session_id: session_id,
            answer: aiAnswer
        });

    } catch (e) {
        console.error('[/chat] Error:', e);
        return res.status(500).json({ error: `AI 채팅 중 오류: ${e.message}` });
    }
});

// [신규] 음성 샘플 검증 라우트
router.post('/verify-voice-sample', upload.single('audio'), async (req, res) => {
    const audioFile = req.file;
    const { script } = req.body;

    if (!audioFile || !script) {
        return res.status(400).json({ error: "오디오 파일과 원본 대본이 모두 필요합니다." });
    }

    try {
        const result = await verify_voice_sample(audioFile.buffer, audioFile.mimetype, script);
        if (!result.success) {
            return res.status(500).json({ error: result.error });
        }
        return res.json(result.data);
    } catch (e) {
        console.error('[/verify-voice-sample] Error:', e);
        return res.status(500).json({ error: `음성 검증 중 서버 오류: ${e.message}` });
    }
});




module.exports = router;