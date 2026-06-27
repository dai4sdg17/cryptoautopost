# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> 이 문서는 **코딩룰(how)** 이다. 제품 요구사항(what)은 [`PRD.md`](./PRD.md)를 단일 기준(source of truth)으로 삼는다. 둘이 충돌하면 PRD를 먼저 확인하고, 필요 시 사용자에게 묻는다.
> 상위 규칙: `C:\Users\dream\my-work\CLAUDE.md`(언어/커뮤니케이션 규칙)를 상속한다 — 응답·주석·커밋·문서는 한국어, 변수/함수명은 영어.

---

## 1. 프로젝트 한 줄 요약
CoinDesk "Most Read" 인기 기사를 스크래핑 → 내 과거 글 벡터 DB를 **RAG**로 참고 → 내 관점·문체를 반영한 한국어 블로그/네이버 포스팅을 Claude API로 생성하는 **백엔드 없는 단일 페이지 브라우저 도구**. 설정·키는 `localStorage`, 글 본문·임베딩 벡터는 `IndexedDB`에 저장.

## 2. 기술 스택 결정 (확정)
- **Vanilla HTML + CSS + JavaScript (ES modules), 빌드 단계 없음.** 프레임워크/번들러/패키지 매니저를 도입하지 않는다.
- 파일을 브라우저에서 바로 열거나 정적 서버로 띄우면 동작해야 한다. (`npm`, webpack, vite 등 금지 — 도입하려면 먼저 사용자 승인)
- 외부 런타임 의존성 금지: CDN 스크립트/외부 폰트/외부 CSS에 의존하지 않는다. 필요한 것은 인라인.
  - 사유: Artifact(claude.ai/code)로도 그대로 배포 가능하도록 자기완결(self-contained) 유지.
- 단일 페이지. 가능하면 `index.html` 하나, 로직이 커지면 `js/` 폴더로 ES module 분리.

## 3. 실행 / 개발
- **실행**: `index.html`을 브라우저에서 직접 열거나, 로컬 정적 서버 사용.
  - `python -m http.server 8000` 후 `http://localhost:8000` (CORS 프록시 fetch 테스트 시 `file://`보다 안정적).
- **빌드/린트/테스트 명령은 아직 없음.** 추가할 경우 이 문서를 갱신한다. (테스트 도입 시 무빌드 원칙을 깨지 않는 경량 방식 우선)

## 4. 핵심 아키텍처 / 데이터 흐름
전체가 클라이언트에서 돈다. 큰 그림:

```
[Most Read 불러오기]
  → CORS 프록시 경유로 coindesk.com HTML fetch
  → DOMParser로 "Most Read" 섹션 파싱 → 인기 기사 목록(순위·제목·링크)
  → (실패 시) RSS → (그래도 실패) 사용자 수동 붙여넣기   ※ 3단계 폴백

[기사 선택]
  → (필요 시) 기사 페이지를 프록시로 추가 fetch하여 본문/요약 확보

[RAG 검색]
  → 선택 기사 텍스트 → Voyage AI 임베딩 → IndexedDB의 과거 글 벡터와 코사인 유사도(brute-force)
  → 유사 글 top-K 추출 (콜드 스타트: 글 없으면 건너뜀)

[포스팅 생성]
  → 기사 요약 + 사용자 관점/톤/길이 + (RAG로 뽑은 내 과거 글 예시)
  → Claude API(브라우저 직접 호출) → 한국어 초안 + 참고 출처 표시

[저장/누적]
  → 결과를 IndexedDB posts에 저장 → Voyage 임베딩 → vectors에 누적 (다음 검색 대상이 됨)
```

모듈을 나눌 때 권장 책임 경계 (디렉토리 강제는 아님):
- **scraper**: 프록시 fetch + HTML 파싱 + 폴백 체인. *셀렉터 의존부를 한 곳에 모은다*(깨지기 쉬운 영역 격리).
- **embedder**: Voyage AI 임베딩 호출(+CORS 폴백). 모델/차원 상수 한 곳 관리.
- **vectorStore**: IndexedDB CRUD + 코사인 유사도 검색(top-K). 임베딩 의존부 격리.
- **generator**: RAG 컨텍스트 조립 + Claude API 호출 + 프롬프트 구성.
- **storage**: `localStorage` 키/설정 읽기·쓰기 + 스키마.
- **ui**: 렌더링/이벤트. 위 모듈을 호출만 한다.

## 5. 프로젝트 특화 규칙 (반드시 지킬 것)
- **스크래핑은 깨질 것을 전제로 짠다.** CoinDesk HTML 셀렉터에 의존하는 코드는 한 모듈에 격리하고, 파싱 실패 시 예외를 던지지 말고 **다음 폴백으로 넘어가며** UI에 출처/실패 상태를 표시한다.
- **CORS 프록시는 교체 가능하게.** 프록시 URL을 상수/설정으로 두고 하드코딩 분산 금지. 1차 실패 시 2차 시도 가능 구조.
- **Claude API는 브라우저에서 직접 호출**한다. 요청 시 `x-api-key`와 함께 `anthropic-dangerous-direct-browser-access: true` 헤더가 필요하다. 모델 ID 등 호출 규격은 추측하지 말고 `/claude-api` 스킬을 참고한다.
  - 기본 모델은 비용·품질 균형을 위해 `claude-sonnet-4-6`을 기본값으로 하되 설정에서 바꿀 수 있게 한다.
- **임베딩은 Voyage AI를 쓴다(Claude에는 임베딩 API가 없다).** 모델/차원을 상수로 두고, 검색 시점과 저장 시점에 **동일 모델**을 사용한다(차원·모델이 다르면 비교 불가). 브라우저 직호출 CORS 차단 시 프록시 폴백. 임베딩 호출은 과금되므로 같은 글을 중복 임베딩하지 않는다.
- **RAG 규칙**: 검색은 IndexedDB 전체 로드 후 JS 코사인 유사도(개인 규모이므로 brute-force로 충분). **콜드 스타트**(저장된 글 0건)에서는 RAG를 건너뛰고 관점 입력만으로 생성한다(빈 컨텍스트로 호출하지 말 것). 생성 결과에는 **참고한 과거 글(출처)** 을 표시한다.
- **API 키 취급**: Claude·Voyage 두 키 모두 `localStorage`에만 저장하고 코드/커밋에 절대 넣지 않는다. UI에 키 입력란을 두고, 노출 위험을 고지(개인용 전제).
- **저장소 스키마는 버전 키를 둔다.** localStorage는 `autoposting.v1.*`, IndexedDB는 DB명/스토어명/버전을 storage·vectorStore 모듈 상수로 관리. 벡터는 용량이 크므로 **localStorage가 아닌 IndexedDB**에 저장. 저장 실패를 처리.
- **외부 텍스트 신뢰 금지**: 스크래핑/API 결과를 DOM에 넣을 때 `innerHTML` 직접 주입 대신 `textContent`/안전 렌더링 사용(XSS 방지).
- **범위 밖 기능을 임의로 추가하지 않는다**: 실제 SNS 자동 게시, 로그인, 서버형 벡터 DB, 다국어 출력은 이번 버전 금지(PRD §6). 필요하면 먼저 제안.

## 6. 다음 단계
PRD(what) → **CLAUDE.md(how, 현재)** → `/plan` → wireframe → 바이브코딩. 구현 착수 전 `/plan`으로 폴백 체인·프록시 선택·모듈 분리를 구체화한다.
