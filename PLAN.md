# PLAN — CoinDesk Autoposting 구현 계획

> 작성일: 2026-06-27 · 기준: [`PRD.md`](./PRD.md)(what) + [`CLAUDE.md`](./CLAUDE.md)(how)
> 절차: PRD → CLAUDE.md → **PLAN(현재)** → wireframe → 바이브코딩

---

## 1. 아키텍처 한눈에
무빌드 Vanilla JS 단일 페이지. 책임별 ES module 분리.

```
index.html          ← 마크업 + 패널 골격, 모듈 진입점
css/style.css       ← 인라인 또는 단일 파일 스타일
js/
 ├─ app.js          ← 진입점. 이벤트 연결, 패널 오케스트레이션
 ├─ scraper.js      ← CORS 프록시 fetch + HTML 파싱 + 폴백 (★깨지기 쉬운 영역 격리)
 ├─ embedder.js     ← Voyage AI 임베딩 호출(+CORS 폴백), 모델/차원 상수
 ├─ vectorStore.js  ← IndexedDB CRUD + 코사인 유사도 top-K 검색
 ├─ generator.js    ← RAG 컨텍스트 조립 + Claude API 호출 + 프롬프트 구성
 ├─ storage.js      ← localStorage 키/설정 스키마 (버전 키)
 └─ ui.js           ← 렌더링/안전 출력(textContent), 상태 표시
```

데이터 흐름: `Most Read → scraper → 목록 → 선택 → embedder(기사) → vectorStore 검색(top-K) → generator(RAG+Claude) → 결과 렌더 → 저장 시 embedder+vectorStore에 누적`

## 2. 저장소 스키마 (v1)
**localStorage** (작은 값)
| 키 | 내용 |
|---|---|
| `autoposting.v1.claudeApiKey` | Claude API 키 |
| `autoposting.v1.voyageApiKey` | Voyage AI 키 |
| `autoposting.v1.settings` | `{ model, embedModel, tone, length, perspective, topK }` |

**IndexedDB** `autoposting`(DB) — 누적·벡터
| 스토어 | 레코드 |
|---|---|
| `posts` | `{ id, sourceUrl, title, summary, perspective, result, createdAt }` |
| `vectors` | `{ postId, embedding(float[]), model, dim }` |

## 3. 작업 단계 (순서대로)

### Step 0 — 스캐폴딩
- `index.html` + `css/style.css` + 빈 `js/*.js` 모듈 골격, ES module 로딩 확인.
- 로컬 서버 실행 확인(`python -m http.server`).

### Step 1 — storage.js + vectorStore.js (의존성 없는 기반부터)
- storage: localStorage 키/설정 상수, `getKeys/setKeys`, `getSettings/saveSettings`.
- vectorStore: IndexedDB 초기화(DB/스토어/버전), `savePost`, `saveVector`, `listPosts`, `getPost`, `deletePost`, `searchTopK(queryVec, k)`(코사인 유사도 brute-force). 저장/파싱 실패 방어.

### Step 2 — scraper.js (★핵심 리스크)
- CORS 프록시 상수(1차/2차 교체 가능). `fetchHtml(url)` → 프록시 경유.
- `parseMostRead(html)`: `DOMParser`로 "Most Read" 섹션 셀렉터 파싱 → `[{rank, title, link}]`.
- **폴백 체인**: ① 프록시A → ② 프록시B → ③ RSS → ④ 수동 붙여넣기. 각 단계 결과에 `source` 라벨.
- 실패 시 throw 대신 다음 폴백 + 상태 반환.
- ⚠️ 실제 CoinDesk HTML 셀렉터는 구현 시 실물 응답으로 확정(현재 HTML에 Most Read 존재 확인됨).

### Step 3 — embedder.js (★RAG 핵심)
- `embed(text)`: Voyage AI 임베딩 엔드포인트 호출, 모델/차원 상수. CORS 차단 시 프록시 폴백.
- 같은 글 중복 임베딩 방지(과금 절약). 규격은 `/claude-api`(임베딩 섹션)·Voyage 문서로 확정.

### Step 4 — UI: 기사 패널
- `[Most Read 불러오기]` 버튼 → scraper 호출 → 목록 렌더(순위·제목·시각·링크·출처 배지).
- 항목 선택 상태 관리. 로딩/에러/폴백 상태 표시.

### Step 5 — generator.js (RAG) + 설정 패널
- 설정 패널: Claude/Voyage 키 입력(저장), 관점/톤/길이/모델/topK.
- `generatePost({article, perspective, tone, length, ...})`:
  1. `embed(기사텍스트)` → `vectorStore.searchTopK` → 유사 과거 글 K건 (0건이면 RAG 생략 = 콜드 스타트).
  2. RAG 컨텍스트(내 과거 글 예시) + 기사 + 관점 → Claude 프롬프트 조립.
  3. Anthropic 직접 호출(`x-api-key` + `anthropic-dangerous-direct-browser-access: true`), 기본 `claude-sonnet-4-6`.
  4. 결과 + **참고 출처(RAG로 뽑힌 글)** 반환.

### Step 6 — 결과 패널 + 내 글 보관함
- 결과 textarea + `[복사]`/`[저장]`. 저장 시 posts 저장 → `embed` → vectors 누적.
- 참고 출처 목록 표시. 보관함(제목·날짜·벡터화 여부) 렌더, 재로드/삭제.
- 새로고침 후 IndexedDB 유지 확인.

### Step 7 — 마무리
- 폴백 경로·콜드 스타트·키 없음/네트워크 실패 점검, 시드 글 입력 안내, 사용법 문구.

## 4. 미해결 결정 (구현 중 확정)
- **CORS 프록시 선택**: allorigins / corsproxy 중 실측 후 1·2차 결정 (스크래핑·임베딩 공용).
- **Claude API 호출 규격**: `/claude-api` 스킬로 확정.
- **Voyage 임베딩 규격**(엔드포인트/모델명/차원/CORS 허용 여부): Voyage 문서로 확정.
- **Most Read 셀렉터**: 실물 HTML 응답 보고 확정 + 폴백 보강.

## 5. 다음 단계
이 계획 승인 후 **wireframe**(화면 골격 스케치) → 바이브코딩(Step 0부터).
