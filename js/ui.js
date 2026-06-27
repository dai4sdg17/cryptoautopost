// ui.js — DOM 렌더링/안전 출력 유틸 (외부 텍스트는 textContent로만 넣는다)
export const $ = (sel) => document.querySelector(sel);

export function setStatus(el, text, kind = "") {
  el.textContent = text || "";
  el.style.color = kind === "error" ? "#c5221f" : kind === "ok" ? "#1a7f37" : "";
}

// 기사 목록 렌더. onSelect(article, liEl) 콜백.
export function renderArticles(listEl, articles, selectedLink, onSelect) {
  listEl.replaceChildren();
  if (!articles.length) {
    const li = document.createElement("li");
    li.className = "placeholder";
    li.textContent = "기사가 없습니다. 'Most Read 불러오기' 또는 '직접 붙여넣기'를 사용하세요.";
    listEl.appendChild(li);
    return;
  }
  articles.forEach((a) => {
    const li = document.createElement("li");
    if (a.link && a.link === selectedLink) li.classList.add("selected");

    const rank = document.createElement("div");
    rank.className = "rank";
    rank.textContent = a.rank;

    const box = document.createElement("div");
    const title = document.createElement("div");
    title.className = "art-title";
    title.textContent = a.title || "(제목 없음)";
    const meta = document.createElement("div");
    meta.className = "art-meta";
    const badge = document.createElement("span");
    badge.className = "src-badge";
    badge.textContent = a.source || "";
    meta.append(badge);
    if (a.link) {
      meta.append(document.createTextNode(" "));
      const link = document.createElement("a");
      link.href = a.link;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "원문";
      link.style.fontSize = "11px";
      link.addEventListener("click", (e) => e.stopPropagation());
      meta.append(link);
    }
    box.append(title, meta);
    li.append(rank, box);
    li.addEventListener("click", () => onSelect(a));
    listEl.appendChild(li);
  });
}

// RAG 출처 렌더
export function renderRag(boxEl, listEl, samples) {
  listEl.replaceChildren();
  if (!samples || !samples.length) {
    boxEl.classList.remove("hidden");
    const d = document.createElement("div");
    d.className = "rag-item placeholder";
    d.textContent = "콜드 스타트(참고할 과거 글 없음) — 관점만으로 생성했습니다.";
    listEl.appendChild(d);
    return;
  }
  boxEl.classList.remove("hidden");
  samples.forEach((s) => {
    const d = document.createElement("div");
    d.className = "rag-item";
    d.textContent = `· ${s.title || "무제"}`;
    const sim = document.createElement("span");
    sim.className = "sim";
    sim.textContent = `유사도 ${s.score.toFixed(2)}`;
    d.append(document.createTextNode(" "), sim);
    listEl.appendChild(d);
  });
}

// 보관함 렌더. onOpen(post), onDelete(id)
export function renderArchive(listEl, posts, onOpen, onDelete) {
  listEl.replaceChildren();
  if (!posts.length) {
    const d = document.createElement("div");
    d.className = "placeholder";
    d.textContent = "저장한 글이 벡터와 함께 쌓입니다 (쓸수록 RAG 품질↑).";
    listEl.appendChild(d);
    return;
  }
  posts.forEach((p) => {
    const item = document.createElement("div");
    item.className = "saved-item";

    const titleNode = document.createTextNode(p.title || "무제");
    const meta = document.createElement("div");
    meta.className = "d";
    const date = (p.createdAt || "").slice(0, 16).replace("T", " ");
    meta.append(document.createTextNode(date + " · "));
    const vec = document.createElement("span");
    vec.className = "vec " + (p.vectorized ? "ok" : "pend");
    vec.textContent = p.vectorized ? "벡터화됨" : "임베딩 대기";
    meta.append(vec);

    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "삭제";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      onDelete(p.id);
    });

    item.append(titleNode, meta, del);
    item.addEventListener("click", () => onOpen(p));
    listEl.appendChild(item);
  });
}
