# knowledge_graph_chatbot

PDF를 올리면 자동으로 **지식 그래프**를 만들고, 사용자가 챗봇과 대화하며 그래프를 **확장·수정**할 수 있는 학습 도구. Next.js 16 (React 19) + Supabase + Drizzle 위에 OpenAI tool-use agent loop를 직접 구현했다.

```
User → PDF 업로드
     ↓
[parse-pdf]    unpdf → 청크 (페이지/단락 단위, 수식/figure placeholder)
[extract-nodes] gpt-4o-mini × 섹션별 병렬, JSON schema 강제
[dedup]         Levenshtein + 기존 노드 fuzzy 매칭
[insertNodesAndMappings]  chunkNodeMappings (N:M)
[deepen-py 후처리] Judge → Revise → Summarize → WriteBack
     ↓
status=ready → 그래프 시각화 + 챗봇 도구로 확장
```

## 핵심 설계 결정

### 1. 5-step Tool-use Agent Loop (`lib/agent/runner.ts`)
- LangChain/LangGraph 안 쓰고 **직접 구현** — 승인 워크플로우(HITL)를 끼우기 위해서.
- 매 iteration: LLM 호출 → `tool_calls` 받음 → 승인 필요/자동 실행 분리 → `waitForApproval` 차단 → 승인된 것만 execute → 결과를 history에 append → 다음 iteration.
- 최대 5 iterations.

### 2. 5개 Custom Tools (`lib/agent/tools/`)

| 도구 | 승인 | 역할 |
|---|---|---|
| `query_graph` | × | 노드 조건 조회 + 1-hop 이웃, fuzzy label 매칭 |
| `find_path` | × | 두 노드 간 최단 경로 |
| `extract_concepts` | × | 사용자 발화에서 후보 개념 추출 |
| `summarize_subgraph` | × | 부분 그래프 LLM 요약 |
| `add_node` | ✓ | 새 노드 생성 (HITL 카드로 미리보기 후 승인) |
| `add_edge` | ✓ | 엣지 생성 (source/target 검증 + 자기-루프 방지) |

`tool.requiresApproval` 플래그로 자동/수동 분리. 거부 시 LLM에 "사용자가 거부함" 결과를 돌려줘 다음 iteration에서 대안 행동을 유도.

### 3. Approval Store — 어댑터 패턴 (`lib/agent/approval-store.ts`)
- **InMemoryApprovalStore**: 로컬·단일 인스턴스 전용 (`Map<sessionId, Promise>`).
- **PostgresApprovalStore**: serverless/Vercel 호환. `pending_approvals` 테이블 INSERT → 500ms polling → resolve가 행을 UPDATE.
- `APPROVAL_STORE=postgres`로 어댑터 전환. 마이그레이션: `drizzle/0004_pending_approvals.sql`.

### 4. PDF 추출 파이프라인 (`lib/pipeline/`)
- `parse-pdf.ts`: unpdf로 페이지별 텍스트 → MIN=40자 / MAX=2000자 단락 정규화 → 비문자 비율 35%↑ chunk는 `equation_placeholder`/`figure_placeholder`.
- `extract-nodes.ts`: 섹션당 gpt-4o-mini, 5개 병렬, `chunkOrdinals` 검증 (섹션 외 참조 금지, 섹션당 최대 15 노드).
- `process-document.ts`: 내부 dedup (정규화 label + Levenshtein ≤2) + 기존 DB 노드와 fuzzy 매칭으로 중복 insert 방지.
- 노드 추출 직후 deepen-py(`PY_PIPELINE_URL`)에 fire-and-forget POST → Judge/Revise/Summarize 후처리.

### 5. 출처 추적 (`/api/nodes/[id]/sources`)
- 노드 클릭 시 매핑된 chunk들을 ordinal 순서로 표시. 노드 label 토큰을 추출해 chunk text에서 `<mark>`로 highlight.
- 페이지 번호, chunk ordinal, 펼치기/접기 토글.
- `chunk_node_mappings`로 N:M 지원 — 한 chunk가 여러 노드, 한 노드가 여러 chunk.

### 6. 실시간 진행률 (`/documents`)
- Supabase Realtime UPDATE 구독 + 5/30s 적응형 폴링 fallback.
- 7단계 상태 stepper: `uploaded → parsing → extracting → judging → summarizing → ready / failed`.

## 디렉토리

```
app/
├── api/
│   ├── agent/
│   │   ├── chat/route.ts     SSE 스트리밍 (runAgent 이벤트 → 클라이언트)
│   │   └── approve/route.ts  POST {sessionId, decisions} → resolveApproval
│   ├── documents/             업로드/조회/삭제
│   └── nodes/[id]/sources/    출처 chunk 조회 (highlight 정보 포함)
├── documents/page.tsx         Realtime + 폴링 진행률 UI
└── graph/
    ├── _components/           ChatPanel, RightPanel, NodeSources, ApprovalCard
    ├── _hooks/useAgent.ts     클라이언트 측 SSE 이벤트 핸들링
    └── ...
lib/
├── agent/
│   ├── runner.ts              5-step tool-use loop
│   ├── tools/                 5개 tool 정의 + execute
│   ├── approval-store.ts      ApprovalStore interface + Memory/Postgres
│   └── approval.ts            호환성 wrapper
├── pipeline/                  PDF → 노드 추출 파이프라인
├── db/
│   ├── schema.ts              Drizzle (Supabase Postgres)
│   └── index.ts               lazy postgres-js 클라이언트
└── supabase/
    ├── admin.ts               service_role (서버 전용)
    └── client.ts              anon (브라우저 Realtime용)
drizzle/                       마이그레이션 SQL
```

## 실행

### 환경 변수 (`.env.local`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

DATABASE_URL=                  # Drizzle 마이그레이션·런타임 쿼리
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini        # 기본값

PY_PIPELINE_URL=                # deepen-py 서비스 (옵션 — 없으면 1차 추출만)
APPROVAL_STORE=memory           # serverless면 postgres
DEV_AUTH_BYPASS_USER_ID=        # mock 단일 사용자 모드
```

### 셋업

```bash
npm install
npm run db:migrate              # drizzle/*.sql 적용
npm run dev                     # localhost:3000
```

### 그래프에서 챗봇 사용

1. `/upload`에서 PDF 올림 → `/documents`에서 진행률 확인
2. `ready` 되면 `/graph`로 이동 → 노드 클릭 시 출처 chunk 확인
3. 챗봇에 "X라는 개념을 추가해줘" → ApprovalCard 뜸 → 승인 시 노드 추가

## 면접 어필 포인트

- **Tool-use loop를 직접 구현** — LangChain 안 쓴 이유: HITL approval을 끼우려면 framework 추상화가 방해됨. 5-step iteration + 자동/수동 분리 + 거부 시 대안 유도까지 직접 컨트롤.
- **HITL을 어댑터 패턴으로** — InMemory(로컬) / Postgres(prod) 두 어댑터. serverless 다중 인스턴스에서도 동작.
- **출처 추적 + label highlight** — 그냥 "chunk 보여주기"가 아니라 노드 라벨 토큰을 chunk 텍스트에서 `<mark>` 처리. 환각 의심 시 사용자가 즉시 확인 가능.
- **두 가지 LLM 트랙 분리** — 1차 추출(in-app)은 빠른 응답 우선, 후처리(deepen-py)는 품질 우선. 파이프라인 부담 분산.
- **Cold-start 대응 retry** — `process-document.ts`의 deepen-py 핸드오프는 3회 재시도 + 지수 backoff (5s/15s/15s, 500ms/1500ms 간격). 4xx는 즉시 중단, 5xx/네트워크 에러만 재시도. 실패해도 `status=ready`로 graceful degrade.
- **Section/Roadmap 양방향 동기화** — Section.roadmapId를 source-of-truth로 두고 Roadmap.sectionIds는 wrapper에서 derive. 두 store 분리에도 정합성 깨지지 않음.
- **Next.js 16 + React 19** — async `params` Promise, `after()` API로 fire-and-forget 백그라운드 작업, Realtime + 적응형 폴링 fallback.

## 관련 레포

[deepen-py](../deepen-py) — Judge/Revise/Summarize/Eval 후처리. 이 레포의 `/api/documents/upload` → `process-document.ts` 끝에 fire-and-forget 호출.
