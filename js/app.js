// app.js — 진입점. 이벤트 연결 + 패널 오케스트레이션
import { $, setStatus, renderArticles, renderRag, renderArchive } from "./ui.js";
import * as storage from "./storage.js";
import * as scraper from "./scraper.js";
import * as embedder from "./embedder.js";
import * as generator from "./generator.js";
import * as vectorStore from "./vectorStore.js";

// ── 앱 상태 ──
const state = {
  articles: [],
  selected: null, // { title, url, body, link }
  lastRag: [],    // 마지막 생성에 사용된 RAG 샘플
};

// ── DOM 참조 ──
const el = {
  load: $("#btn-load"),
  paste: $("#btn-paste"),
  manualBox: $("#manual-box"),
  manualTitle: $("#manual-title"),
  manualUrl: $("#manual-url"),
  manualBody: $("#manual-body"),
  manualAdd: $("#btn-manual-add"),
  articleStatus: $("#article-status"),
  articleList: $("#article-list"),

  claudeKey: $("#claude-key"),
  voyageKey: $("#voyage-key"),
  perspective: $("#perspective"),
  tone: $("#tone"),
  length: $("#length"),
  model: $("#model"),
  topk: $("#topk"),
  generate: $("#btn-generate"),
  saveSettings: $("#btn-save-settings"),
  genStatus: $("#gen-status"),

  result: $("#result"),
  ragBox: $("#rag-box"),
  ragList: $("#rag-list"),
  copy: $("#btn-copy"),
  savePost: $("#btn-save-post"),
  saveStatus: $("#save-status"),

  archiveList: $("#archive-list"),
};

// ── 초기화: 저장된 키/설정 로드 ──
function init() {
  const keys = storage.getKeys();
  el.claudeKey.value = keys.claude;
  el.voyageKey.value = keys.voyage;
  const s = storage.getSettings();
  el.perspective.value = s.perspective || "";
  el.tone.value = s.tone;
  el.length.value = s.length;
  el.model.value = s.model;
  el.topk.value = String(s.topK);
  refreshArchive();
  renderArticles(el.articleList, [], null, selectArticle);
}

// ── 기사 선택 ──
function selectArticle(a) {
  state.selected = { title: a.title, url: a.link || a.url || "", body: a.summary || a.body || "", link: a.link };
  renderArticles(el.articleList, state.articles, a.link || a.url, selectArticle);
  setStatus(el.articleStatus, `선택됨: ${a.title?.slice(0, 40) || ""}`, "ok");
}

// ── Most Read 불러오기 ──
el.load.addEventListener("click", async () => {
  el.load.disabled = true;
  setStatus(el.articleStatus, "불러오는 중…");
  try {
    const { ok, list, source, error } = await scraper.loadArticles();
    state.articles = list;
    renderArticles(el.articleList, list, null, selectArticle);
    if (ok) setStatus(el.articleStatus, `${list.length}건 로드됨 · 출처 ${source}`, "ok");
    else setStatus(el.articleStatus, error, "error");
  } catch (e) {
    setStatus(el.articleStatus, "실패: " + e.message, "error");
  } finally {
    el.load.disabled = false;
  }
});

// ── 직접 붙여넣기 토글 ──
el.paste.addEventListener("click", () => el.manualBox.classList.toggle("hidden"));

el.manualAdd.addEventListener("click", () => {
  const title = el.manualTitle.value.trim();
  const body = el.manualBody.value.trim();
  if (!title && !body) {
    setStatus(el.articleStatus, "제목이나 본문을 입력하세요.", "error");
    return;
  }
  const a = { rank: "✎", title: title || "(수동 입력)", link: el.manualUrl.value.trim(), body, source: "manual" };
  state.articles = [a, ...state.articles];
  renderArticles(el.articleList, state.articles, a.link, selectArticle);
  selectArticle(a);
  el.manualBox.classList.add("hidden");
});

// ── 설정 저장 ──
function currentSettings() {
  return {
    model: el.model.value,
    tone: el.tone.value,
    length: el.length.value,
    topK: parseInt(el.topk.value, 10),
    perspective: el.perspective.value.trim(),
  };
}
el.saveSettings.addEventListener("click", () => {
  storage.setKeys({ claude: el.claudeKey.value.trim(), voyage: el.voyageKey.value.trim() });
  storage.saveSettings(currentSettings());
  setStatus(el.genStatus, "설정·키 저장됨", "ok");
});

// ── 포스팅 생성 (RAG) ──
el.generate.addEventListener("click", async () => {
  if (!state.selected) {
    setStatus(el.genStatus, "먼저 기사를 선택하세요.", "error");
    return;
  }
  const claudeKey = el.claudeKey.value.trim();
  const voyageKey = el.voyageKey.value.trim();
  if (!claudeKey) {
    setStatus(el.genStatus, "Claude API 키를 입력하세요.", "error");
    return;
  }
  // 키/설정 자동 저장
  storage.setKeys({ claude: claudeKey, voyage: voyageKey });
  storage.saveSettings(currentSettings());

  const s = storage.getSettings();
  el.generate.disabled = true;
  state.lastRag = [];
  el.ragBox.classList.add("hidden");

  try {
    // 본문 보강: 본문이 비었고 링크가 있으면 프록시로 가져오기 시도
    let body = state.selected.body;
    if ((!body || body.length < 50) && state.selected.link) {
      setStatus(el.genStatus, "기사 본문 가져오는 중…");
      body = (await scraper.fetchArticleText(state.selected.link)) || body;
      state.selected.body = body;
    }

    // RAG 검색 (Voyage 키 있고 topK>0 일 때)
    let ragSamples = [];
    if (s.topK > 0 && voyageKey) {
      try {
        setStatus(el.genStatus, "내 과거 글 검색 중(임베딩)…");
        const queryText = `${state.selected.title}\n${body}`;
        const { embedding } = await embedder.embed(queryText, { apiKey: voyageKey, model: s.embedModel });
        ragSamples = await vectorStore.searchTopK(embedding, s.topK);
      } catch (e) {
        console.warn("RAG 검색 건너뜀:", e);
        setStatus(el.genStatus, "RAG 검색 실패 — 관점만으로 생성합니다.", "error");
      }
    }
    state.lastRag = ragSamples;

    setStatus(el.genStatus, "Claude 생성 중…");
    const text = await generator.generatePost({
      article: { title: state.selected.title, url: state.selected.url, body },
      perspective: s.perspective,
      tone: s.tone,
      length: s.length,
      model: s.model,
      apiKey: claudeKey,
      ragSamples,
    });
    el.result.value = text;
    renderRag(el.ragBox, el.ragList, ragSamples);
    setStatus(el.genStatus, "완료 ✓", "ok");
  } catch (e) {
    setStatus(el.genStatus, "생성 실패: " + e.message, "error");
  } finally {
    el.generate.disabled = false;
  }
});

// ── 복사 ──
el.copy.addEventListener("click", async () => {
  if (!el.result.value) return;
  try {
    await navigator.clipboard.writeText(el.result.value);
    setStatus(el.saveStatus, "복사됨", "ok");
  } catch {
    el.result.select();
    document.execCommand("copy");
    setStatus(el.saveStatus, "복사됨", "ok");
  }
});

// ── 저장 + 벡터화 ──
el.savePost.addEventListener("click", async () => {
  const result = el.result.value.trim();
  if (!result) {
    setStatus(el.saveStatus, "저장할 내용이 없습니다.", "error");
    return;
  }
  el.savePost.disabled = true;
  try {
    const title = (state.selected?.title || result.split("\n")[0] || "무제").replace(/^#+\s*/, "").slice(0, 80);
    const post = await vectorStore.savePost({
      sourceUrl: state.selected?.url || "",
      title,
      summary: (state.selected?.body || "").slice(0, 300),
      perspective: storage.getSettings().perspective,
      result,
    });
    setStatus(el.saveStatus, "저장됨. 벡터화 중…");
    await refreshArchive();

    // 임베딩 (Voyage 키 있을 때)
    const voyageKey = el.voyageKey.value.trim();
    if (voyageKey) {
      try {
        const { embedding, model, dim } = await embedder.embed(
          `${title}\n${result}`,
          { apiKey: voyageKey, model: storage.getSettings().embedModel }
        );
        await vectorStore.saveVector({ postId: post.id, embedding, model, dim });
        setStatus(el.saveStatus, "저장 + 벡터화 완료 ✓", "ok");
      } catch (e) {
        setStatus(el.saveStatus, "저장됨(벡터화 실패: " + e.message + ")", "error");
      }
    } else {
      setStatus(el.saveStatus, "저장됨 (Voyage 키 없어 임베딩 생략)", "ok");
    }
    await refreshArchive();
  } catch (e) {
    setStatus(el.saveStatus, "저장 실패: " + e.message, "error");
  } finally {
    el.savePost.disabled = false;
  }
});

// ── 보관함 ──
async function refreshArchive() {
  try {
    const posts = await vectorStore.listPosts();
    renderArchive(el.archiveList, posts, openPost, deletePost);
  } catch (e) {
    console.warn("보관함 로드 실패", e);
  }
}
function openPost(p) {
  el.result.value = p.result || "";
  setStatus(el.saveStatus, `'${(p.title || "").slice(0, 30)}' 로드됨`, "ok");
}
async function deletePost(id) {
  if (!confirm("이 글을 삭제할까요? (벡터도 함께 삭제됩니다)")) return;
  await vectorStore.deletePost(id);
  await refreshArchive();
}

init();
