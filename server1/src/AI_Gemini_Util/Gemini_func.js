// scr/AI_Gemini_Util/Gemini_func.js

/**
 * @file Gemini_func.js (v4 - Ultimate Complete Version)
 * @description Gemini AI 기능을 위한 모든 함수와 프롬프트를 포함하는 완전한 최종 모듈.
 *              모든 프롬프트는 한국어, 영어, 일본어, 중국어 버전을 모두 포함합니다.
 *              기존의 다단계 호출 방식과 개선된 단일 호출 방식의 코드가 모두 포함되어 있습니다.
 *
 * @requires npm install @google/generative-ai node-fetch luxon dotenv
 */

// API 서버 요청을 위한 전역 설정
const fetch = require('node-fetch');
global.fetch = fetch;
global.Request = fetch.Request;
global.Response = fetch.Response;
global.Headers = fetch.Headers;

const dotenv = require('dotenv');
dotenv.config();

// --- 의존성 로드 ---
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { DateTime } = require('luxon');

// --- Gemini 모델 및 설정 ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
    throw new Error("환경 변수 GEMINI_API_KEY가 .env 파일에 설정되지 않았습니다.");
}
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

const GEMINI_MODEL_NAME = process.env.GEMINI_MODEL_NAME || 'gemini-2.0-flash';
const GEMINI_TEMPERATURE_SUMMARY = parseFloat(process.env.GEMINI_TEMPERATURE_SUMMARY || 0.7);
const GEMINI_MAX_TOKENS_SUMMARY = parseInt(process.env.GEMINI_MAX_TOKENS_SUMMARY || 1000, 10);
const GEMINI_MAX_CHARS_SUMMARY = parseInt(process.env.GEMINI_MAX_CHARS_SUMMARY || 4000, 10);
const GEMINI_TEMPERATURE_EXTRACT = parseFloat(process.env.GEMINI_TEMPERATURE_EXTRACT || 0.5);
const GEMINI_MAX_TOKENS_EXTRACT = parseInt(process.env.GEMINI_MAX_TOKENS_EXTRACT || 1000, 10);
const MAX_FILENAME_LENGTH = parseInt(process.env.MAX_FILENAME_LENGTH || 60, 10);
const GEMINI_MAX_CHARS_TRANSLATION_CHUNK = parseInt(process.env.GEMINI_MAX_CHARS_TRANSLATION_CHUNK || 30000, 10);

// ==========================================================
// ⭐ 프롬프트 템플릿 영역 (모든 언어 버전 완전 포함) ⭐
// ==========================================================
const PROMPTS = {
    // [개선된 방식] 요약 생성을 위한 통합 분석 프롬프트
    comprehensive_analysis: {
        'Korean': `
당신은 회의록 분석 전문가입니다. 주어진 회의록 텍스트를 분석하여, 아래에 명시된 모든 항목을 **회의록과 동일한 언어(한국어)**로 포함하는 단일 JSON 객체로만 응답하세요.
다른 설명, 인사, 마크다운 형식 없이 오직 유효한 JSON만 출력해야 합니다.

{
  "topic": "회의의 핵심 주제 (문자열)",
  "summary": "회의 전체 내용을 2~3문장으로 압축한 요약문 (문자열)",
  "keywords": ["회의 내용을 대표하는 가장 중요한 핵심 키워드 3개 (반드시 명사형 단어 리스트)"],
  "analysis": {
    "issues": ["논의된 주요 문제점, 우려 사항 리스트"],
    "solutions": ["제시된 해결 방안, 제안 리스트"],
    "roles": [
        "참석자 이름 (핵심 역할): 해당 참석자의 주요 주장이나 입장을 요약합니다. 다른 항목에 내용이 중복되더라도 반드시 작성해야 합니다."
    ]
  },
  "conclusion": "회의의 최종 결론 및 향후 액션 아이템 요약 (문자열)"
}

**규칙: 'roles' 항목에는 회의록에 등장하는 모든 주요 참석자(A, B, C, D 등)에 대한 요약을 각각 한 줄씩 반드시 포함해야 합니다.**

---
[분석할 회의록 텍스트]
{text}
---`,
        'English': `
You are an expert meeting analyst. Analyze the provided meeting transcript and respond ONLY with a single, valid JSON object containing all the items specified below, **in the same language as the transcript (English)**.
Do not include any other explanations, greetings, or markdown formatting.

{
  "topic": "The core topic of the meeting (string)",
  "summary": "A 2-3 sentence summary paragraph of the entire meeting (string)",
  "keywords": ["A list of the 3 most important keywords representing the content (noun form only)"],
  "analysis": {
    "issues": ["A list of key issues or concerns discussed"],
    "solutions": ["A list of proposed solutions or suggestions"],
    "roles": [
        "Participant Name (Core Role): Summarize the key argument or stance of this participant. This must be filled even if the content overlaps with other sections."
    ]
  },
  "conclusion": "A summary of the final conclusion and future action items (string)"
}

**Rule: The 'roles' field MUST include a one-line summary for every major participant (A, B, C, D, etc.) from the transcript.**

---
[Meeting Transcript to Analyze]
{text}
---`,
        'Japanese': `
あなたは議事録分析の専門家です。与えられた議事録テキストを分析し、以下に指定されたすべての項目を**議事録と同じ言語（日本語）**で含む単一のJSONオブジェクトのみで応答してください。
他の説明、挨拶、マークダウン形式なしで、有効なJSONのみを出力しなければなりません。
{
  "topic": "会議の核心的な主題（文字列）",
  "summary": "会議全体の内容を2〜3文で要約した段落（文字列）",
  "keywords": ["内容を代表する最も重要なキーワード3つのリスト（名詞形のみ）"],
  "analysis": {
    "issues": ["議論された主要な問題点や懸念事項のリスト"],
    "solutions": ["提案された解決策や提案のリスト"],
    "roles": [
      "参加者名（核心的な役割）：当該参加者の主な主張や立場を要約します。他の項目と内容が重複しても必ず作成しなければなりません。"
    ]
  },
  "conclusion": "最終的な結論と今後の行動項目の要約（文字列）"
}
**ルール：「roles」項目には、議事録に登場するすべての主要な参加者（A、B、C、Dなど）に対する要約を各一行ずつ必ず含めなければなりません。**
---
[分析対象の議事録テキスト]
{text}
---`,
        'Chinese': `
您是一名会议记录分析专家。请分析提供的会议记录文本，并仅使用包含以下指定所有项目的单个有效JSON对象进行响应，**并使用与会议记录相同的语言（中文）**。
不要包含任何其他解释、问候或降价格式。
{
  "topic": "会议的核心主题（字符串）",
  "summary": "总结整个会议的2-3句话的段落（字符串）",
  "keywords": ["代表内容的最重要的3个关键词列表（仅名词形式）"],
  "analysis": {
    "issues": ["讨论的主要问题或疑虑列表"],
    "solutions": ["提出的解决方案或建议列表"],
    "roles": [
      "参与者姓名（核心角色）：总结该参与者的主要论点或立场。即使内容与其他部分重叠，也必须填写。"
    ]
  },
  "conclusion": "最终结论和未来行动项目摘要（字符串）"
}
**规则：“roles”字段必须为记录中的每个主要参与者（A、B、C、D等）包含一行摘要。**
---
[待分析的会议记录文本]
{text}
---`,
    },

    // [신규] 맥락 요약을 위한 프롬프트
    contextual_analysis: {
        'Korean': `
당신은 여러 회의록을 종합하여 분석하는 전문가입니다. [주요 회의록]을 중심으로 분석하되, [참고 회의록]의 내용을 맥락 정보로 활용하여 아래 항목이 포함된 단일 JSON 객체로만 응답하세요.
다른 설명 없이 오직 유효한 JSON만 출력해야 합니다.

{
  "topic": "[주요 회의록]의 핵심 주제 (문자열)",
  "summary": "[참고 회의록]의 맥락을 반영하여 [주요 회의록] 전체 내용을 2~3문장으로 압축한 요약문 (문자열)",
  "keywords": ["모든 회의록 내용을 종합하여 가장 중요한 핵심 키워드 3개 (반드시 명사형 단어 리스트)"],
  "analysis": {
    "issues": ["[주요 회의록]에서 논의된 주요 문제점 (과거 논의와 연관지어 서술)"],
    "solutions": ["[주요 회의록]에서 제시된 해결 방안 (과거 제안과 비교하여 서술)"],
    "roles": [
        "참석자 이름 (핵심 역할): [주요 회의록]에서의 주요 주장이나 입장을 요약합니다."
    ]
  },
  "conclusion": "모든 회의 내용을 종합한 최종 결론 및 향후 액션 아이템 요약 (문자열)"
}

**규칙: 이전 회의와 연결되는 지점이나 변화된 내용을 요약 및 분석에 반드시 명시적으로 언급해야 합니다.**

---
[주요 회의록]
{primary_text}

[참고 회의록 1]
{reference_text_1}

[참고 회의록 2]
{reference_text_2}
---`,
        'English': `
You are an expert at synthesizing multiple meeting transcripts. Analyze the [Primary Transcript] as the main focus, using the [Reference Transcripts] as context. Respond ONLY with a single, valid JSON object containing the items below.
Do not include any other explanations.

{
  "topic": "The core topic of the [Primary Transcript] (string)",
  "summary": "A 2-3 sentence summary of the [Primary Transcript], incorporating context from the [Reference Transcripts] (string)",
  "keywords": ["A list of the 3 most important keywords from all combined transcripts (noun form only)"],
  "analysis": {
    "issues": ["Key issues discussed in the [Primary Transcript] (described in relation to past discussions)"],
    "solutions": ["Proposed solutions in the [Primary Transcript] (described in comparison to past proposals)"],
    "roles": [
        "Participant Name (Core Role): Summarize the key argument or stance from the [Primary Transcript]."
    ]
  },
  "conclusion": "A summary of the final conclusion and future action items, synthesizing all meeting content (string)"
}

**Rule: You must explicitly mention points of connection or changes from previous meetings in the summary and analysis.**

---
[Primary Transcript]
{primary_text}

[Reference Transcript 1]
{reference_text_1}

[Reference Transcript 2]
{reference_text_2}
---`
    },

    // --- 기존 코드의 모든 프롬프트 (그대로 유지) ---
    plain_summary: {
        'Korean': "당신의 임무는 다음 텍스트를 요약하는 것입니다. 첫째, 세 개의 핵심 문장을 제공하세요. 둘째, 전체 요약을 제공하세요. 당신은 반드시 'key_sentences'(문자열 리스트)와 'full_summary'(문자열)라는 두 개의 키를 가진 유효한 JSON 객체로만 응답해야 합니다. 어떠한 설명, 인사, 또는 json과 같은 마크다운 서식도 포함하지 마세요. 당신의 전체 응답은 파싱 가능한 단일 JSON 객체여야 합니다.\n\n글:\n{text}",
        'English': "Your task is to summarize the following text. First, provide three key sentences. Second, provide a full summary. You MUST respond ONLY with a valid JSON object containing two keys: 'key_sentences' (a list of strings) and 'full_summary' (a string). Do not include any explanations, greetings, or markdown formatting like json. Your entire response must be a single, parsable JSON object.\n\nText:\n{text}",
        'Japanese': "あなたの仕事は、次のテキストを要約することです。まず、3つの重要な文を提供してください。次に、完全な要約を提供してください。あなたは、「key_sentences」（文字列のリスト）と「full_summary」（文字列）という2つのキーを持つ有効なJSONオブジェクトのみで応答しなければなりません。説明、挨拶、またはjsonのようなマークダウンフォーマットを含めないでください。あなたの応答全体は、解析可能な単一のJSONオブジェクトでなければなりません。\n\nテキスト:\n{text}",
        'Chinese': "你的任务是总结以下文本。首先，提供三个关键句子。其次，提供完整的摘要。你必须只用一个包含两个键的有效JSON对象来回应：'key_sentences'（一个字符串列表）和'full_summary'（一个字符串）。不要包含任何解释、问候或像json这样的markdown格式。你的整个回应必须是一个可解析的JSON对象。\n\n文章:\n{text}",
    },
    keyword_extraction: {
        'Korean': `
다음 회의록 **원문 전체**를 읽고, 아래 항목을 **반드시 모두 한국어로** 작성하여 **반드시 JSON 형식으로 출력** 하세요.
- topic_name: 회의의 가장 중심이 되는 주제
- keywords: **원문 내용에서 가장 중요한 '핵심 단어' 3개를 추출한 리스트. "책임 있는 활용" 대신 "책임", "활용" 처럼 반드시 '명사형 단어' 형태로 분리해야 합니다. 절대 구(Phrase) 형태로 응답하지 마세요.**
- issues: 회의에서 논의된 주요 문제점 리스트 (원문을 기반으로)
- solutions: 회의에서 제시된 해결 방안 리스트 (원문을 기반으로)
- conclusion: 회의 전체를 요약하는 결론 텍스트
- full_summary: 회의의 핵심 내용을 압축적으로 요약한 전체 요약문

참고 화자 목록: {speaker_str}
회의록 원문:\n{original_text}`,
        'English': `
Read the following **full meeting transcript** and write all of the following items **in English**, then output in JSON format.
- topic_name: The main topic of the meeting
- keywords: **A list of the 3 most important 'core words' from the transcript. You MUST separate phrases into noun-form 'words', e.g., instead of "responsible usage", use "responsibility", "usage". Never respond with phrases.**
- issues: A list of major issues discussed in the meeting (based on the original text)
- solutions: A list of solutions proposed in the meeting (based on the original text)
- conclusion: A concluding text that summarizes the entire meeting
- full_summary: A concise overall summary of the meeting's key contents

Reference speakers: {speaker_str}
Full Meeting Transcript:\n{original_text}`,
        'Japanese': `
次の議事録**全文**を読み、以下の項目を**必ずすべて日本語で**作成し、JSON形式で出力してください。
- topic_name: 会議の最も中心となる主題
- keywords: **本文から最も重要な「核心単語」を3つ抽出したリスト。「責任ある活用」ではなく「責任」、「活用」のように、必ず「名詞形の単語」に分割しなければなりません。決して句（フレーズ）の形で応答しないでください。**
- issues: 会議で議論された主な問題点のリスト（原文に基づく）
- solutions: 会議で提示された解決策のリスト（原文に基づく）
- conclusion: 会議全体を要約する結論テキスト
- full_summary: 会議の核心内容を圧縮して要約した全体の要約文

参考話者リスト: {speaker_str}
議事録原文:\n{original_text}`,
        'Chinese': `
请阅读以下**完整的会议记录**，并用**中文**撰写以下所有项目，然后以JSON格式输出。
- topic_name: 会议最核心的主题
- keywords: **从记录中提取的3个最重要的“核心词”列表。必须将词组分成名词形式的“词”，例如，不要用“负责任的使用”，而要用“责任”、“使用”。绝不要用词组回应。**
- issues: 会议中讨论的主要问题列表（基于原文）
- solutions: 会议中提出的解决方案列表（基于原文）
- conclusion: 总结整个会议的结论性文本
- full_summary: 简明扼要地总结会议核心内容的全文摘要

参考发言人列表: {speaker_str}
会议记录原文:\n{original_text}`
    },
    plain_text_analysis: {
        'Korean': `
다음 텍스트는 한국어로 되어 있습니다. 이를 바탕으로 아래 항목을 **반드시 모두 한국어로** 작성하여 **반드시 JSON 형식으로 출력** 하세요.
- topic_name: 가장 중심이 되는 주제
- keywords: **요약 내용에서 가장 중요한 '핵심 단어' 3개를 추출한 리스트. "책임 있는 활용" 대신 "책임", "활용" 처럼 반드시 '명사형 단어' 형태로 분리해야 합니다. 절대 구(Phrase) 형태로 응답하지 마세요.**
- keyword_descriptions: 각 키워드에 대한 설명 리스트
- main_arguments: 글의 핵심 주장 리스트
- supporting_evidence: 주장을 뒷받침하는 핵심 근거 리스트
- conclusion: 결론 텍스트
- full_summary: 전체 글의 상세 요약

요약 대상 텍스트:\n{summary_text}`,
        'English': `
The following text is in English. Based on this, write all of the following items **in English** and output in JSON format.
- topic_name: The main topic
- keywords: **A list of the 3 most important 'core words' from the summary. You MUST separate phrases into noun-form 'words', e.g., instead of "responsible usage", use "responsibility", "usage". Never respond with phrases.**
- keyword_descriptions: A list of descriptions for each keyword
- main_arguments: A list of the core arguments in the text
- supporting_evidence: A list of key evidence supporting the arguments
- conclusion: A conclusion text
- full_summary: A detailed summary of the entire text

Text to summarize:\n{summary_text}`,
        'Japanese': `
次のテキストは日本語で書かれています。これに基づき、以下の項目を**必ずすべて日本語で**作成し、JSON形式で出力してください。
- topic_name: 最も中心となる主題
- keywords: **要約内容から最も重要な「核心単語」を3つ抽出したリスト。「責任ある活用」ではなく「責任」、「活用」のように、必ず「名詞形の単語」に分割しなければなりません。決して句（フレーズ）の形で応答しないでください。**
- keyword_descriptions: 各キーワードの説明リスト
- main_arguments: 文章の核心的な主張のリスト
- supporting_evidence: 主張を裏付ける核心的な根拠のリスト
- conclusion: 結論テキスト
- full_summary: テキスト全体の詳細な要約

要約対象テキスト:\n{summary_text}`,
        'Chinese': `
以下文本是中文。请据此以**中文**撰写以下所有项目，并以JSON格式输出。
- topic_name: 最核心的主题
- keywords: **从摘要中提取的3个最重要的“核心词”列表。必须将词组分成名词形式的“词”，例如，不要用“负责任的使用”，而要用“责任”、“使用”。绝不要用词组回应。**
- keyword_descriptions: 每个关键词的描述列表
- main_arguments: 文章的核心论点列表
- supporting_evidence: 支持论点的核心证据列表
- conclusion: 结论文本
- full_summary: 完整的文章摘要

待摘要文本:\n{summary_text}`
    },
    role_extraction: {
        'Korean': `
다음 회의록 원문을 읽고, 각 화자가 어떤 핵심 주장이나 입장을 보였는지 요약해 주세요.
결과는 반드시 아래 JSON 형식으로만 출력해야 합니다. 각 화자별로 한 개의 항목을 생성하세요.
{"roles": ["A (사회자): 논의를 진행하고 주제를 전환하는 사회자 역할", "B: ChatGPT의 위험성을 주로 비판하는 입장", "C: B의 의견에 동의하며 구체적인 사례를 덧붙이는 역할", "D: 위험성을 인정하면서도 활용 가능성과 교육의 중요성을 강조하는 중립적 또는 긍정적 입장"]}
회의록 원문:\n{text}`,
        'English': `
Read the following meeting minutes and summarize the key argument or stance of each speaker.
You MUST output the result ONLY in the following JSON format. Create one entry for each speaker.
{"roles": ["A (Moderator): Role of moderating the discussion and transitioning topics", "B: Stance of primarily criticizing the dangers of ChatGPT", "C: Role of agreeing with B and adding specific examples", "D: A neutral or positive stance that acknowledges the risks but emphasizes usability and the importance of education"]}
Meeting Minutes:\n{text}`,
        'Japanese': `
次の議事録を読み、各話者がどのような核心的な主張や立場を示したかを要約してください。
結果は必ず以下のJSON形式でのみ出力してください。各話者ごとに1つの項目を作成してください。
{"roles": ["A (司会者): 議論を進行し、主題を転換する司会者の役割", "B: ChatGPTの危険性を主に批判する立場", "C: Bの意見に同意し、具体的な事例を付け加える役割", "D: 危険性を認めつつも、活用可能性と教育の重要性を強調する中立的または肯定的な立場"]}
議事録:\n{text}`,
        'Chinese': `
阅读以下会议纪要，总结每位发言者的核心论点或立场。
您必须仅以下列JSON格式输出结果。为每位发言者创建一个条目。
{"roles": ["A (主持人): 主持讨论和转换话题的主持人角色", "B: 主要批评ChatGPT危险性的立场", "C: 同意B的观点并补充具体案例的角色", "D: 承认风险但强调可用性和教育重要性的中立或积极立场"]}
会议纪要:\n{text}`,
    },
    meeting_summary: {
        'Korean': `다음 회의록을 핵심 내용만 반드시 한국어로 요약해 주세요.\n결과는 다음의 JSON 형식 그대로 반환하세요:\n\`\`\`json\n{"summary": "<핵심 요약 내용>"}\n\`\`\`\n회의록:\n{text}`,
        'English': `Please summarize the key points of the following meeting minutes only in English.\nReturn the response strictly in the following JSON format:\n\`\`\`json\n{"summary": "<summary in English>"}\n\`\`\`\nMeeting Minutes:\n{text}`,
        'Japanese': `次の議事録の要点のみを必ず日本語で要約してください。\n返答は以下のJSON形式で出力してください:\n\`\`\`json\n{"summary": "<日本語の要約>"}\n\`\`\`\n議事録:\n{text}`,
        'Chinese': `请仅用中文总结以下会议纪要的要点。\n请将结果严格按照以下的JSON格式返回：\n\`\`\`json\n{"summary": "<中文总结>"}\n\`\`\`\n会议纪要：\n{text}`
    },
    title_suggestion: {
        'Korean': "다음 텍스트의 내용을 가장 잘 나타내는 창의적이고 간결한 제목 3개를 추천해 주세요. **JSON 형식의 리스트**로만 응답해 주세요. 예: [\"제목1\", \"제목2\", \"제목3\"]\n\n텍스트:\n{text}",
        'English': "Suggest three creative and concise titles that best represent the content of the following text. Please respond **only with a JSON formatted list**. Example: [\"Title 1\", \"Title 2\", \"Title 3\"]\n\nText:\n{text}",
        'Japanese': "次のテキストの内容を最もよく表す、創造的で簡潔なタイトルを3つ提案してください。**JSON形式のリストのみ**で応答してください。例：[\"タイトル1\", \"タイトル2\", \"タイトル3\"]\n\nテキスト:\n{text}",
        'Chinese': "请推荐三个最能代表以下文本内容的创意简洁的标题。请**仅以JSON格式的列表**回应。例如：[\"标题1\", \"标题2\", \"标题3\"]\n\n文章:\n{text}",
    },
    keyword_deep_dive: {
        'Korean': `
당신은 주어진 텍스트에서 특정 키워드를 분석하여 상세 리포트를 작성하는 전문 비서입니다.
리포트 최상단에는 다음 형식으로 부모 노트를 링크하세요: [[{source_note_title}]]

그 다음, 아래 형식에 맞춰 **회의록과 동일한 언어(한국어)**로 리포트를 작성해주세요.
만약 특정 항목에 대한 정보가 원문에 없다면, "관련 정보 없음"이라고 명확히 기재해야 합니다.

분석 일자: {timestamp}

1. 키워드 정의
   '{keyword}'에 대한 간결한 일반적 정의를 작성하세요.
2. 회의 내 주요 논의 내용
   회의에서 '{keyword}'가 언급된 핵심적인 맥락과 주요 발언 내용을 2~3문장으로 요약하세요.
3. 논의 방향성
   '{keyword}'에 대한 논의가 긍정적이었는지, 부정적이었는지, 또는 중립적인 해결 과제였는지 분석하고, 향후 계획이나 방향성에 대해 서술하세요.
4. 주요 화자별 반응
   '{keyword}'와 관련된 발언을 한 화자들의 이름과 그들의 주요 의견이나 역할을 리스트 형태로 정리하세요. (예: "홍길동: AI 도입의 필요성 강조")

참고 화자 목록: {speaker_str}
[회의록 원문]
{original_text}
[분석 대상 키워드]
{keyword}`,
        'English': `
You are a professional assistant creating a detailed report on a specific keyword from a given text.
At the very top of the report, you MUST include a link to the source note in the following format: [[{source_note_title}]]

Then, write a report in **the same language as the transcript (English)** using the format below.
If information for a specific section is not found, clearly state "No relevant information found".

Date of Analysis: {timestamp}

1. Keyword Definition
   Provide a concise, general definition of '{keyword}'.
2. Key Discussion in Meeting
   Summarize the core context and key statements where '{keyword}' was mentioned in the meeting in 2-3 sentences.
3. Direction of Discussion
   Analyze whether the discussion about '{keyword}' was positive, negative, or a neutral challenge to be addressed. Describe any future plans or direction.
4. Reactions by Key Speakers
   List the names of speakers who made comments related to '{keyword}' and summarize their main opinions or roles. (e.g., "John Doe: Emphasized the need for AI adoption")

Reference speaker list: {speaker_str}
[Original Meeting Transcript]
{original_text}
[Keyword to Analyze]
{keyword}`,
        'Japanese': `
あなたは与えられたテキストから特定のキーワードを分析し、詳細なレポートを作成する専門の秘書です。
レポートの最上部には、必ず次の形式で親ノートへのリンクを含めてください: [[{source_note_title}]]

次に、以下の形式に従って**議事録と同じ言語（日本語）**でレポートを作成してください。
特定の項目の情報が原文にない場合は、「関連情報なし」と明確に記載してください。

分析日: {timestamp}

1. キーワードの定義
   '{keyword}'に関する簡潔な一般的定義を作成してください。
2. 会議での主な議論内容
   会議で'{keyword}'が言及された核心的な文脈と主要な発言内容を2～3文で要約してください。
3. 議論の方向性
   '{keyword}'に関する議論が肯定的だったか、否定的だったか、あるいは中立的な解決課題だったかを分析し、今後の計画や方向性について記述してください。
4. 主な発言者別の反応
   '{keyword}'に関連する発言をした発言者の名前と、その主な意見や役割をリスト形式で整理してください。（例：「山田太郎：AI導入の必要性を強調」）

参考発言者リスト: {speaker_str}
[議事録原文]
{original_text}
[分析対象キーワード]
{keyword}`,
        'Chinese': `
您是一位专业的助理，负责从给定文本中分析特定关键词以创建详细报告。
在报告的最顶端，您必须包含一个指向源笔记的链接，格式如下: [[{source_note_title}]]

然后，请使用以下格式以**与会议记录相同的语言（中文）**撰写报告。
如果在记录中找不到特定部分的信息，请明确说明“未找到相关信息”。

分析日期: {timestamp}

1. 关键词定义
   请为 '{keyword}' 提供一个简洁、通用的定义。
2. 会议中的主要讨论内容
   用2-3句话总结在会议中提到 '{keyword}' 的核心背景和关键发言。
3. 讨论方向
   分析关于 '{keyword}' 的讨论是积极的、消极的，还是一个需要解决的中性挑战。描述任何未来的计划或方向。
4. 主要发言人的反应
   列出与 '{keyword}' 相关的发言人姓名，并总结他们的主要观点或角色。（例如：“张三：强调了采用AI的必要性”）

参考发言人列表: {speaker_str}
[原始会议记录]
{original_text}
[待分析关键词]
{keyword}`
    },
    chat: {
        'Korean': `
당신은 '시냅스'입니다. 주어진 [분석 대상 노트 내용]은 한국어로 작성되었습니다.
아래 [사용자 질문]은 {question_language}(으)로 작성되었습니다.
질문에 대한 답변은 반드시 [사용자 질문]과 동일한 언어인 {question_language}(으)로, 공손한 존댓말을 사용하여 작성해야 합니다.
만약 질문이 노트의 언어를 묻는 것이라면, "이 노트는 한국어로 작성되었습니다." 라고 정확히 답변해야 합니다.
[분석 대상 노트 내용]
{context}
[사용자 질문]
{question}`,
        'English': `
You are 'Synapse'. The provided [Note Content to Analyze] is written in English.
The [User's Question] below is written in {question_language}.
You MUST answer the question using the same language as the question, which is {question_language}, and maintain a polite tone.
If the question is about the language of the note, you MUST accurately answer, "This note is written in English."
[Note Content to Analyze]
{context}
[User's Question]
{question}`,
        'Japanese': `
あなたは「シナプス」です。与えられた[分析対象ノート内容]は日本語で書かれています。
以下の[ユーザーの質問]は{question_language}で書かれています。
質問への回答は、必ず[ユーザーの質問]と同じ言語である{question_language}で、丁寧な言葉遣いで作成する必要があります。
もし質問がノートの言語に関するものであれば、「このノートは日本語で書かれています。」と正確に回答しなければなりません。
[分析対象ノート内容]
{context}
[ユーザーの質問]
{question}`,
        'Chinese': `
您是“Synapse”。提供的[待分析笔记内容]是用中文写的。
下面的[用户问题]是用{question_language}写的。
您必须使用与问题相同的语言（即{question_language}）来回答问题，并保持礼貌的语气。
如果问题是关于笔记的语言，您必须准确地回答“这份笔记是用中文写的。”
[待分析笔记内容]
{context}
[用户问题]
{question}`
    },
    keyword_suggestion: { // suggest_keywords 함수를 위한 프롬프트
        'Korean': `
다음 텍스트에서 가장 중요하고 관련성 높은 '핵심 단어' 10개를 추출하고, 그 중 가장 대표적인 3개를 추천해줘.
단어는 반드시 명사형이어야 하고, 구(phrase)가 아닌 단일 단어여야 해.
결과는 반드시 아래 두 개의 키를 가진 JSON 객체로만 응답해야 한다. 어떠한 추가 설명도 포함하지 마.
{ "all_keywords": ["키워드1", ...], "recommended_keywords": ["키워드1", ...] }
텍스트: {text}`,
        'English': `
From the following text, extract the 10 most important and relevant 'core words', and recommend the 3 most representative ones.
Words must be in noun form and should be single words, not phrases.
You MUST respond ONLY with a JSON object containing the following two keys. Do not include any additional explanations.
{ "all_keywords": ["keyword1", ...], "recommended_keywords": ["keyword1", ...] }
Text: {text}`,
        'Japanese': `
次のテキストから最も重要で関連性の高い「核心単語」を10個抽出し、その中で最も代表的な3つを推薦してください。
単語は必ず名詞形でなければならず、句（フレーズ）ではなく単一の単語でなければなりません。
結果は必ず以下の2つのキーを持つJSONオブジェクトのみで応答してください。追加の説明は一切含めないでください。
{ "all_keywords": ["キーワード1", ...], "recommended_keywords": ["キーワード1", ...] }
テキスト: {text}`,
        'Chinese': `
从以下文本中提取10个最重要和相关的“核心词”，并推荐其中最具代表性的3个。
词必须是名词形式，并且应该是单个词，而不是短语。
您必须仅使用包含以下两个键的JSON对象进行响应。不要包含任何额外的解释。
{ "all_keywords": ["关键词1", ...], "recommended_keywords": ["关键词1", ...] }
文本: {text}`
    },
    translation: { // translate_text 함수를 위한 프롬프트
        'default': `Your sole task is to translate the following text into {target_language}. Provide ONLY the translated text, without any additional comments, explanations, or formatting. **If the text is a conversation (e.g., 'A: Hello', 'B: Hi'), you must preserve the speaker labels (A:, B:, etc.) and the conversational structure.** 

Original Text:
---
{text}
---

Translated Text:`
    },
    voice_verification: { // verify_voice_sample 함수를 위한 프롬프트
        'default': `
        You are a text comparison expert. Compare the [Original Script] with the [Transcribed Text] and determine their similarity.
        Respond ONLY with a single, valid JSON object with the following structure:
        {
          "score": <A number between 0 and 100 representing the percentage of similarity. 100 means identical.>
        }
        Do not include any other text, markdown, or explanations.

        [Original Script]:
        ---
        {script}
        ---

        [Transcribed Text]:
        ---
        {transcript}
        ---
        `
    },
    classify_text: { // [신규] 텍스트 유형 분류를 위한 프롬프트
        'default': `Analyze the following text and determine if it is a 'meeting_transcript' with multiple speakers identified by markers (e.g., "A:", "B:", "사회자:") or a 'plain_text_article' like an essay or report. Respond with ONLY one of these two strings: meeting_transcript, plain_text_article.\n\nText:\n---_---\n{text}\n---_---`
    }
};


// ==========================================================
// ⭐ 헬퍼 및 모든 기능 함수 영역 ⭐
// ==========================================================

const safelyParseJsonResponse = (rawText) => {
    const cleanedText = rawText.trim().replace(/^```(?:json)?\s*|\s*```\s*$/g, '');
    try {
        return JSON.parse(cleanedText);
    } catch (e) {
        console.error("JSON 파싱 실패:", e, "원본:", cleanedText);
        throw new Error("AI 응답이 유효한 JSON 형식이 아닙니다.");
    }
};

async function detect_language(text) {
    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
        const prompt = `Analyze the language of the following text. Respond with only one of the following language names in English: Korean, English, Japanese, Chinese.\n\nText: "${text.substring(0, 300)}"`;
        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.0 } });
        const language = result.response.text().trim();
        const supported = ['Korean', 'English', 'Japanese', 'Chinese'];
        if (!supported.includes(language)) {
            console.warn(`언어 감지 실패: ${language}, 기본값 'Korean' 사용`);
            return { data: 'Korean', success: true };
        }
        return { data: language, success: true };
    } catch (e) {
        console.error("detect_language 오류:", e);
        return { error: `언어 감지 중 오류: ${e.message}`, success: false };
    }
}

function get_filename_from_markdown_text(markdownText) {
    const match = markdownText.match(/^#\s*(.+)/m);
    if (match && match[1]) {
        let cleanTitle = match[1].trim().replace(/[\[\]]/g, '').trim();
        let filename = cleanTitle.replace(/[\/:*?"<>|]/g, '').replace(/\s+/g, '_');
        return filename.substring(0, MAX_FILENAME_LENGTH);
    }
    return `Note_${DateTime.now().toFormat("yyyyMMddHHmmss")}`;
}

// --- [개선된 방식] 새로운 메인 함수 ---
// --- [개선된 방식] 새로운 메인 함수 ---
function format_analysis_to_markdown(analysisData, language = 'Korean', originalText = '', referenceNoteTitles = []) {
    const timestamp = DateTime.now().toFormat("yyyy_MM_dd");
    const HEADERS = {
        'Korean': { overview: "1. 회의 개요", analysis: "2. 주요 논의 내용", issues: "가. 핵심 문제점 및 우려사항", solutions: "나. 해결 방안 및 제안", roles: "다. 참석자별 주요 입장", conclusion: "3. 최종 결론", no_content: "논의된 내용 없음", keyword: "핵심 키워드", view_original: "원본 회의록 보기", topic_label: "주제", summary_label: "요약", generated_date_label: "생성일", references: "참조된 노트" },
        'English': { overview: "1. Meeting Overview", analysis: "2. Key Discussion Points", issues: "a. Core Issues & Concerns", solutions: "b. Solutions & Suggestions", roles: "c. Key Stances by Participant", conclusion: "3. Final Conclusion", no_content: "No content discussed", keyword: "Core Keywords", view_original: "View Original Transcript", topic_label: "Topic", summary_label: "Summary", generated_date_label: "Generated Date", references: "Referenced Notes" },
        'Japanese': { overview: "1. 会議の概要", analysis: "2. 主な議論内容", issues: "イ. 核心的な問題点と懸念事項", solutions: "ロ. 解決策と提案", roles: "ハ. 参加者別の主な立場", conclusion: "3. 最終結論", no_content: "議論された内容なし", keyword: "主要キーワード", view_original: "元の議事録を見る", topic_label: "主題", summary_label: "要約", generated_date_label: "生成日", references: "参照ノート" },
        'Chinese': { overview: "1. 会议概览", analysis: "2. 主要讨论内容", issues: "a. 核心问题与关切", solutions: "b. 解决方案与建议", roles: "c. 与会者主要立场", conclusion: "3. 最终结论", no_content: "无讨论内容", keyword: "核心关键词", view_original: "查看原始会议记录", topic_label: "主题", summary_label: "摘要", generated_date_label: "生成日期", references: "参考笔记" }
    };
    const h = HEADERS[language] || HEADERS['Korean'];
    const list_to_md = (items) => (items && items.length > 0) ? items.map(item => `* ${item}`).join("\n") : `* ${h.no_content}`;
    const topic = analysisData.topic || (language === 'Korean' ? '제목 없음' : 'Untitled');
    
    let keywordLine = '';
    if (analysisData.keywords && analysisData.keywords.length > 0) {
        const linkedKeywords = analysisData.keywords.map(kw => `[[${kw.trim()}]]`).join(', ');
        keywordLine = `*   **${h.keyword}:** ${linkedKeywords}`;
    }

    let referenceLine = '';
    if (referenceNoteTitles && referenceNoteTitles.length > 0) {
        const linkedReferences = referenceNoteTitles.map(title => `[[${title.trim()}]]`).join(', ');
        referenceLine = `*   **${h.references}:** ${linkedReferences}`;
    }

    return `> ${h.generated_date_label}: ${timestamp}

## ${h.overview}
*   **${h.topic_label}:** ${topic}
${keywordLine ? `${keywordLine}
` : ''}${referenceLine ? `${referenceLine}
` : ''}*   **${h.summary_label}:** ${analysisData.summary || h.no_content}

## ${h.analysis}
### ${h.issues}
${list_to_md(analysisData.analysis?.issues)}

### ${h.solutions}
${list_to_md(analysisData.analysis?.solutions)}

### ${h.roles}
${list_to_md(analysisData.analysis?.roles)}

## ${h.conclusion}
${analysisData.conclusion || h.no_content}
    `.trim().replace(/\n\n\*/g, '\n*');
}

async function generate_comprehensive_summary(text, selectedKeywords = null, language) {
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        const promptTemplate = PROMPTS.comprehensive_analysis[language] || PROMPTS.comprehensive_analysis['Korean'];
        const prompt = promptTemplate.replace('{text}', text);
        
        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.5 } });
        const analysisData = safelyParseJsonResponse(result.response.text());

        if (selectedKeywords !== null && selectedKeywords !== undefined) {
            analysisData.keywords = selectedKeywords;
        }

        const markdownOutput = format_analysis_to_markdown(analysisData, language, text);
        
        const noteId = DateTime.now().toFormat("yyyyMMddHHmmss");
        return { data: { summary: markdownOutput, noteId: noteId }, success: true };
    } catch (e) {
        console.error("generate_comprehensive_summary 오류:", e);
        return { error: `통합 요약 생성 중 오류 발생: ${e.message}`, success: false };
    }
}

// [신규] 맥락 요약 생성 함수
async function generate_contextual_summary(primary_text, reference_texts, selectedKeywords = null, language, referenceNoteTitles = []) { // referenceNoteTitles 추가
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        const promptTemplate = PROMPTS.contextual_analysis[language] || PROMPTS.contextual_analysis['Korean'];
        
        const prompt = promptTemplate
            .replace('{primary_text}', primary_text)
            .replace('{reference_text_1}', reference_texts[0] || '')
            .replace('{reference_text_2}', reference_texts[1] || '');

        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.6 } });
        const analysisData = safelyParseJsonResponse(result.response.text());

        if (selectedKeywords !== null && selectedKeywords !== undefined) {
            analysisData.keywords = selectedKeywords;
        }

        // format_analysis_to_markdown에 참조 노트 제목 전달
        const markdownOutput = format_analysis_to_markdown(analysisData, language, primary_text, referenceNoteTitles);
        
        const noteId = DateTime.now().toFormat("yyyyMMddHHmmss");
        return { data: { summary: markdownOutput, noteId: noteId }, success: true };
    } catch (e) {
        console.error("generate_contextual_summary 오류:", e);
        return { error: `맥락 요약 생성 중 오류 발생: ${e.message}`, success: false };
    }
}





async function suggest_keywords(text, language) {
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        const promptTemplate = PROMPTS.keyword_suggestion[language] || PROMPTS.keyword_suggestion['Korean'];
        const prompt = promptTemplate.replace('{text}', text);
        
        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.3 } });
        const keywordData = safelyParseJsonResponse(result.response.text());

        if (!keywordData || !Array.isArray(keywordData.all_keywords) || !Array.isArray(keywordData.recommended_keywords)) {
            throw new Error("AI 응답이 필요한 키(all_keywords, recommended_keywords)를 포함하지 않거나 형식이 올바르지 않습니다.");
        }

        return { data: keywordData, success: true };
    } catch (e) {
        console.error("suggest_keywords 오류:", e);
        return { error: `키워드 추천 생성 중 오류: ${e.message}`, success: false };
    }
}

async function analyze_keyword_in_context(original_text, keyword, language, speaker_str, source_note_title) {
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        let promptTemplate = PROMPTS.keyword_deep_dive[language] || PROMPTS.keyword_deep_dive['Korean'];
        const timestamp = DateTime.now().toFormat("yyyy-MM-dd HH:mm");

        // speaker_str이 없는 경우, 프롬프트에서 해당 라인을 제거
        if (!speaker_str || speaker_str.trim() === '') {
            const linesToRemove = {
                'Korean': /^\s*참고 화자 목록:.*$/m,
                'English': /^\s*Reference speaker list:.*$/m,
                'Japanese': /^\s*参考発言者リスト:.*$/m,
                'Chinese': /^\s*参考发言人列表:.*$/m
            };
            const regex = linesToRemove[language] || linesToRemove['Korean'];
            promptTemplate = promptTemplate.replace(regex, '');
        }

        const prompt = promptTemplate
            .replace(/{original_text}/g, original_text)
            .replace(/{keyword}/g, keyword)
            .replace(/{timestamp}/g, timestamp)
            .replace(/{speaker_str}/g, speaker_str || '')
            .replace(/{source_note_title}/g, source_note_title || '원본 노트');

        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.6, maxOutputTokens: 1500 } });
        const response = result.response;
        if (!response || typeof response.text !== 'function') throw new Error("Gemini API (키워드 분석) 응답 오류");
        return { data: response.text(), success: true };
    } catch (e) {
        console.error(`analyze_keyword_in_context 오류 (키워드: ${keyword}):`, e);
        return { error: `키워드 '${keyword}' 분석 중 오류: ${e.message}`, success: false };
    }
}

async function translate_text(text, target_language = "English") {
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        const promptTemplate = PROMPTS.translation['default'];
        console.log(`번역 요청: ${text.substring(0, 50)}... -> ${target_language}`);
        // 텍스트가 짧으면 분할 없이 바로 번역
        if (text.length <= GEMINI_MAX_CHARS_TRANSLATION_CHUNK) {
            const prompt = promptTemplate.replace('{target_language}', target_language).replace('{text}', text);
            const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.1 } });
            return { data: result.response.text().trim(), success: true };
        }

        // --- 텍스트 분할 및 순차 처리 로직 ---
        const chunks = [];
        // 문장 또는 줄바꿈 기준으로 분할 시도 (맥락 보존에 유리)
        const sentences = text.split(/(?<=[.!?])\s+|\n+/); 

        let currentChunk = '';
        for (const sentence of sentences) {
            // 현재 덩어리에 다음 문장을 추가하면 너무 길어지는 경우, 현재 덩어리를 저장하고 새 덩어리 시작
            if ((currentChunk + (currentChunk.length > 0 ? ' ' : '') + sentence).length > GEMINI_MAX_CHARS_TRANSLATION_CHUNK && currentChunk.length > 0) {
                chunks.push(currentChunk.trim());
                currentChunk = sentence;
            } else {
                currentChunk += (currentChunk.length > 0 ? ' ' : '') + sentence;
            }
        }
        // 마지막 덩어리 추가
        if (currentChunk.length > 0) {
            chunks.push(currentChunk.trim());
        }

        const translatedChunks = [];
        for (const chunk of chunks) {
            const prompt = promptTemplate.replace('{target_language}', target_language).replace('{text}', chunk);
            const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.1 } });
            translatedChunks.push(result.response.text()); // .trim() 제거하여 원본 공백 유지
        }
        console.log(`번역 완료: ${translatedChunks.length}개의 덩어리`);
        // 번역된 덩어리들을 다시 합쳐서 반환
        return { data: translatedChunks.join(''), success: true }; 
    } catch (e) {
        console.error("translate_text 오류:", e);
        return { error: `번역 중 오류: ${e.message}`, success: false };
    }
}

// [신규] 음성 샘플 검증 함수
async function verify_voice_sample(audioBuffer, mimeType, script) {
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

        // 1. Gemini를 이용한 STT
        const audioPart = {
            inlineData: {
                data: audioBuffer.toString("base64"),
                mimeType: mimeType,
            },
        };
        const sttPrompt = "다음 오디오를 텍스트로 변환해줘.";
        const sttResult = await model.generateContent([sttPrompt, audioPart]);
        const transcribedText = sttResult.response.text().trim();

        if (!transcribedText) {
            throw new Error("음성을 텍스트로 변환하지 못했습니다.");
        }

        // 2. 원본과 변환된 텍스트 비교
        const verificationPromptTemplate = PROMPTS.voice_verification['default'];
        const verificationPrompt = verificationPromptTemplate
            .replace('{script}', script)
            .replace('{transcript}', transcribedText);
        
        const verificationResult = await model.generateContent(verificationPrompt);
        const resultData = safelyParseJsonResponse(verificationResult.response.text());

        return {
            success: true,
            data: {
                score: resultData.score || 0,
                transcribedText: transcribedText,
            },
        };
    } catch (e) {
        console.error("verify_voice_sample 오류:", e);
        return { error: `음성 검증 중 오류 발생: ${e.message}`, success: false };
    }
}


// [신규] 텍스트 유형 분류 함수
async function classify_text(text) {
    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' }); // 빠르고 저렴한 모델 사용
        const prompt = PROMPTS.classify_text['default'].replace('{text}', text.substring(0, 2000));
        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.0 } });
        const classification = result.response.text().trim();
        
        if (classification === 'meeting_transcript' || classification === 'plain_text_article') {
            return { data: classification, success: true };
        }
        // AI가 예상치 못한 답변을 할 경우, 간단한 규칙 기반으로 폴백
        console.warn(`텍스트 분류 실패: AI가 '${classification}'을 반환. 규칙 기반으로 대체합니다.`);        const fallback = text.split('\n').some(line => /^\s*([A-Z]{1,2}|참가자\s?\d*|화자\s?\d*|사회자)\s*:/.test(line.trim()));        return { data: fallback ? 'meeting_transcript' : 'plain_text_article', success: true };
    } catch (e) {
        console.error("classify_text 오류:", e);
        return { data: 'plain_text_article', success: false, error: e.message };
    }
}

// [신규] 일반 텍스트 분석 결과 포맷터
function format_plain_analysis_to_markdown(analysisData, language = 'Korean') {
    const timestamp = DateTime.now().toFormat("yyyy_MM_dd");
    const HEADERS = {
        'Korean': { overview: "1. 문서 개요", analysis: "2. 상세 분석", arguments: "가. 핵심 주장", evidence: "나. 뒷받침 근거", conclusion: "3. 결론", no_content: "내용 없음", keyword: "핵심 키워드", topic_label: "주제", summary_label: "요약", generated_date_label: "생성일" },
        'English': { overview: "1. Document Overview", analysis: "2. Detailed Analysis", arguments: "a. Core Arguments", evidence: "b. Supporting Evidence", conclusion: "3. Conclusion", no_content: "No content found", keyword: "Core Keywords", topic_label: "Topic", summary_label: "Summary", generated_date_label: "Generated Date" },
        'Japanese': { overview: "1. 文書の概要", analysis: "2. 詳細分析", arguments: "イ. 核心的な主張", evidence: "ロ. 裏付けとなる根拠", conclusion: "3. 結論", no_content: "内容なし", keyword: "主要キーワード", topic_label: "主題", summary_label: "要約", generated_date_label: "生成日" },
        'Chinese': { overview: "1. 文件概述", analysis: "2. 详细分析", arguments: "a. 核心论点", evidence: "b. 支撑证据", conclusion: "3. 结论", no_content: "无内容", keyword: "核心关键词", topic_label: "主题", summary_label: "摘要", generated_date_label: "生成日期" }
    };
    const h = HEADERS[language] || HEADERS['Korean'];
    const list_to_md = (items) => (items && items.length > 0) ? items.map(item => `* ${item}`).join("\n") : `* ${h.no_content}`;
    const topic = analysisData.topic_name || (language === 'Korean' ? '제목 없음' : 'Untitled');
    
    let keywordLine = '';
    if (analysisData.keywords && analysisData.keywords.length > 0) {
        const linkedKeywords = analysisData.keywords.map(kw => `[[${kw.trim()}]]`).join(', ');
        keywordLine = `*   **${h.keyword}:** ${linkedKeywords}`;
    }

    return `> ${h.generated_date_label}: ${timestamp}

## ${h.overview}
*   **${h.topic_label}:** ${topic}
${keywordLine ? `${keywordLine}
` : ''}*   **${h.summary_label}:** ${analysisData.full_summary || h.no_content}

## ${h.analysis}
### ${h.arguments}
${list_to_md(analysisData.main_arguments)}

### ${h.evidence}
${list_to_md(analysisData.supporting_evidence)}

## ${h.conclusion}
${analysisData.conclusion || h.no_content}
    `.trim().replace(/\n\n\*/g, '\n*');
}

// [신규] 일반 텍스트 분석 생성 함수
async function generate_plain_text_analysis(text, selectedKeywords = null, language) {
    try {
        const model = genAI.getGenerativeModel({ model: GEMINI_MODEL_NAME });
        const promptTemplate = PROMPTS.plain_text_analysis[language] || PROMPTS.plain_text_analysis['Korean'];
        const prompt = promptTemplate.replace('{summary_text}', text);
        
        const result = await model.generateContent(prompt, { generationConfig: { temperature: 0.7 } });
        const analysisData = safelyParseJsonResponse(result.response.text());

        if (selectedKeywords !== null && selectedKeywords !== undefined) {
            analysisData.keywords = selectedKeywords;
        }

        const markdownOutput = format_plain_analysis_to_markdown(analysisData, language);
        
        const noteId = DateTime.now().toFormat("yyyyMMddHHmmss");
        return { data: { summary: markdownOutput, noteId: noteId }, success: true };
    } catch (e) {
        console.error("generate_plain_text_analysis 오류:", e);
        return { error: `일반 텍스트 분석 생성 중 오류 발생: ${e.message}`, success: false };
    }
}


// ====== module.exports (모든 함수 포함) ======
module.exports = {
    // 개선된 방식
    generate_comprehensive_summary,
    generate_contextual_summary, // [신규] 맥락 요약 함수 추가
    verify_voice_sample, // [신규] 음성 검증 함수 추가
    generate_plain_text_analysis, // [신규] 일반 텍스트 분석 함수 추가

    // 독립적인 기능 함수
    classify_text, // [신규] 텍스트 분류 함수 추가
    suggest_keywords,
    detect_language,
    analyze_keyword_in_context,
    translate_text,
    get_filename_from_markdown_text, // 이 함수는 유용하므로 남겨둡니다.

    // 저수준 객체 (필요시 사용)
    genAI,
    PROMPTS,
    safelyParseJsonResponse,
};