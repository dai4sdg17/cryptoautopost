// generator.js — RAG 컨텍스트 조립 + Claude API 호출
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";

const LENGTH_GUIDE = {
  short: "약 500자 내외로 간결하게",
  medium: "약 1000자 내외로",
  long: "약 2000자 내외로 충분히 깊이 있게",
};

// RAG 예시(내 과거 글)를 프롬프트 텍스트로 변환
function buildRagBlock(samples) {
  if (!samples || !samples.length) return "";
  const blocks = samples
    .map(
      (s, i) =>
        `[내 과거 글 ${i + 1}] (제목: ${s.title || "무제"})\n${(s.result || "").slice(0, 1200)}`
    )
    .join("\n\n");
  return (
    "다음은 내가 예전에 직접 쓴 글들이다. 이 글들의 문체, 어조, 관점, 문장 길이, 표현 습관을 학습해서 " +
    "새 글도 '같은 사람이 쓴 것'처럼 일관되게 써라. 내용을 복사하지 말고 스타일만 반영해라.\n\n" +
    blocks
  );
}

// article: { title, url, body }  perspective/tone/length/model 은 설정값
export async function generatePost({ article, perspective, tone, length, model, apiKey, ragSamples }) {
  if (!apiKey) throw new Error("Claude API 키가 없습니다.");

  const ragBlock = buildRagBlock(ragSamples);
  const lengthGuide = LENGTH_GUIDE[length] || LENGTH_GUIDE.medium;

  const system =
    "너는 한국어 암호화폐/블록체인 블로거의 글쓰기 비서다. " +
    "네이버 블로그/티스토리에 올릴 한국어 포스팅 초안을 작성한다. " +
    "기사 내용을 한국어로 풀어 설명하되, 반드시 글쓴이의 개인 관점을 녹여라. " +
    "마크다운 제목(#)과 소제목을 사용하고, 마지막에 '출처:' 로 원문 링크를 적어라.";

  const userParts = [];
  if (ragBlock) userParts.push(ragBlock);
  userParts.push(
    `[원문 기사]\n제목: ${article.title}\n${article.url ? "URL: " + article.url + "\n" : ""}내용:\n${(article.body || "").slice(0, 6000)}`
  );
  userParts.push(`[내 관점]\n${perspective || "(특별한 관점 없음 — 균형 잡힌 시각으로)"}`);
  userParts.push(`[작성 지침]\n- 톤: ${tone}\n- 분량: ${lengthGuide}\n- 한국어로, 자연스러운 블로그 문체로.`);

  const body = {
    model: model || "claude-sonnet-4-6",
    max_tokens: 2000,
    system,
    messages: [{ role: "user", content: userParts.join("\n\n---\n\n") }],
  };

  const res = await fetch(CLAUDE_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Claude HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  const json = await res.json();
  const textBlock = (json.content || []).find((b) => b.type === "text");
  return textBlock ? textBlock.text : "(빈 응답)";
}
