// scraper.js — CoinDesk "Most Read" 스크래핑 (CORS 프록시 경유 + 폴백)
// ⚠️ HTML 셀렉터에 의존하는 깨지기 쉬운 영역. 여기 한 곳에 격리한다.

const TARGET = "https://www.coindesk.com/";
const RSS = "https://www.coindesk.com/arc/outboundfeeds/rss/";

// 교체 가능한 CORS 프록시 목록 (1차 실패 시 다음 시도)
const PROXIES = [
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
];

async function fetchVia(url) {
  // 프록시들을 순서대로 시도
  let lastErr;
  for (const make of PROXIES) {
    try {
      const res = await fetch(make(url), { redirect: "follow" });
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("모든 프록시 실패");
}

// CoinDesk 기사 링크처럼 보이는 href 판별
function looksLikeArticle(href) {
  if (!href) return false;
  if (!/coindesk\.com/.test(href)) return false;
  // /markets/2026/06/24/... 같은 날짜 경로 또는 섹션 경로
  return /\/20\d\d\/\d\d\//.test(href) || /\/(markets|business|tech|policy|finance|opinion)\//.test(href);
}

// "Most Read" 섹션을 우선 찾고, 실패하면 기사 링크 휴리스틱으로 폴백
function parseMostRead(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");

  // 전략 A: "Most Read" 텍스트를 가진 헤딩 근처의 링크
  const headings = [...doc.querySelectorAll("h1,h2,h3,h4,span,div")];
  const mostReadHead = headings.find((el) => /most\s*read/i.test(el.textContent || ""));
  if (mostReadHead) {
    let container = mostReadHead.parentElement;
    for (let i = 0; i < 4 && container; i++) {
      const links = [...container.querySelectorAll("a[href]")].filter((a) =>
        looksLikeArticle(a.href)
      );
      if (links.length >= 3) {
        return dedupe(links).slice(0, 10).map((a, i) => ({
          rank: i + 1,
          title: clean(a.textContent),
          link: a.href,
          source: "scraping(most-read)",
        }));
      }
      container = container.parentElement;
    }
  }

  // 전략 B: 페이지 전체에서 기사 링크 수집 (폴백)
  const all = [...doc.querySelectorAll("a[href]")]
    .filter((a) => looksLikeArticle(a.href) && clean(a.textContent).length > 25);
  const list = dedupe(all).slice(0, 10).map((a, i) => ({
    rank: i + 1,
    title: clean(a.textContent),
    link: a.href,
    source: "scraping(heuristic)",
  }));
  return list;
}

function clean(t) {
  return (t || "").replace(/\s+/g, " ").trim();
}

function dedupe(links) {
  const seen = new Set();
  const out = [];
  for (const a of links) {
    const key = a.href.split("?")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

// RSS 폴백 파싱
function parseRss(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  const items = [...doc.querySelectorAll("item")].slice(0, 10);
  return items.map((it, i) => ({
    rank: i + 1,
    title: clean(it.querySelector("title")?.textContent),
    link: clean(it.querySelector("link")?.textContent),
    summary: clean(it.querySelector("description")?.textContent),
    source: "rss(최신순)",
  }));
}

// 공개 API: Most Read 목록을 폴백 체인으로 반환. throw 대신 {ok, list, source, error}
export async function loadArticles() {
  // ① HTML 스크래핑
  try {
    const html = await fetchVia(TARGET);
    const list = parseMostRead(html);
    if (list.length) return { ok: true, list, source: list[0].source };
  } catch (e) {
    console.warn("스크래핑 실패", e);
  }
  // ② RSS
  try {
    const xml = await fetchVia(RSS);
    const list = parseRss(xml);
    if (list.length) return { ok: true, list, source: "rss(최신순)" };
  } catch (e) {
    console.warn("RSS 실패", e);
  }
  // ③ 수동 폴백
  return { ok: false, list: [], source: "manual", error: "자동 수집 실패 — 직접 붙여넣기를 사용하세요." };
}

// 선택 기사 본문 보강 (가능하면 프록시로 기사 페이지 fetch → 텍스트 추출)
export async function fetchArticleText(url) {
  try {
    const html = await fetchVia(url);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const paras = [...doc.querySelectorAll("article p, main p, p")]
      .map((p) => clean(p.textContent))
      .filter((t) => t.length > 40);
    return paras.slice(0, 12).join("\n");
  } catch (e) {
    console.warn("본문 보강 실패", e);
    return "";
  }
}
