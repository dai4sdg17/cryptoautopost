// embedder.js — Voyage AI 임베딩 (Claude에는 임베딩 API가 없음)
// 검색 시점과 저장 시점에 동일 모델을 사용해야 비교 가능.

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";

// CORS 차단 시 우회용 프록시 (POST 지원하는 것)
const PROXIES = [
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
];

async function postJson(url, body, headers) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Voyage HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

// 단일 텍스트 임베딩 → { embedding, model, dim }
export async function embed(text, { apiKey, model = "voyage-3.5" }) {
  if (!apiKey) throw new Error("Voyage API 키가 없습니다.");
  const input = (text || "").slice(0, 8000); // 과도한 길이 방지
  const body = { input: [input], model };
  const headers = { authorization: `Bearer ${apiKey}` };

  // ① 직접 호출
  try {
    const json = await postJson(VOYAGE_URL, body, headers);
    return toResult(json, model);
  } catch (e) {
    console.warn("Voyage 직접 호출 실패, 프록시 시도", e);
  }
  // ② 프록시 폴백
  for (const make of PROXIES) {
    try {
      const json = await postJson(make(VOYAGE_URL), body, headers);
      return toResult(json, model);
    } catch (e) {
      console.warn("Voyage 프록시 실패", e);
    }
  }
  throw new Error("임베딩 호출 실패 (직접 + 프록시 모두). Voyage 키/CORS를 확인하세요.");
}

function toResult(json, model) {
  const embedding = json?.data?.[0]?.embedding;
  if (!Array.isArray(embedding)) throw new Error("임베딩 응답 형식 오류");
  return { embedding, model, dim: embedding.length };
}
