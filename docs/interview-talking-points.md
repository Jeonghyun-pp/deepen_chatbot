# 면접 talking points — Sendbird AI Agent Engineer 인턴

실제 코드 근거가 있는 멘트만. 추상적인 형용사 없이 파일·줄·메커니즘 단위로.

---

## 1. 자기소개 1분 (약 220자, 또박또박 60초)

> 안녕하세요, 박재형입니다. 연세대학교에서 LLM 기반 학습 도구를 개인 프로젝트로 만들고 있고, 핵심은 PDF를 올리면 자동으로 지식 그래프가 생성되고, 그 위에서 사용자가 챗봇과 대화하며 노드를 추가·수정할 수 있는 서비스입니다.
>
> 직접 만든 부분은 세 가지입니다. 첫째, LangChain을 쓰지 않고 OpenAI tool-use 루프를 다섯 단계 이터레이션으로 직접 구현해서, HITL 승인 워크플로우를 끼웠습니다. 둘째, 그 승인 상태를 보관하는 어댑터를 In-Memory와 Postgres 두 가지로 두어서 로컬과 서버리스 환경 모두에서 동작하게 했습니다. 셋째, PDF 추출 파이프라인의 1차 노드 생성은 Next.js 안에서 빠르게 처리하고, Judge/Revise/Summarize 같은 품질 후처리는 FastAPI 마이크로서비스로 분리해서 두 트랙으로 운영합니다.
>
> Sendbird의 AI Agent 인프라가 제가 일년 가까이 직접 부딪혀온 문제와 정확히 겹쳐서 지원했습니다.

**암기 포인트:**
- "LangChain 안 쓰고 직접 구현" — 면접관이 "왜 안 썼냐"고 물으면 다음 페이지 답변 준비
- 숫자 3개: 5단계 / 2 어댑터 / 2 트랙
- 마지막 문장은 회사 이름 명시

---

## 2. runner.ts 5-step 에이전트 루프 30초 설명

> `lib/agent/runner.ts`의 `runAgent`는 async generator입니다. 매 이터레이션에서 네 단계를 돕니다.
>
> 1. OpenAI에 messages + tools 스키마를 보내고 stream으로 받습니다. text는 `text_delta` 이벤트로 즉시 클라이언트에 흘리고, `tool_calls`가 오면 모아둡니다.
> 2. tool_calls를 `TOOLS[name].requiresApproval` 플래그로 자동/수동 두 리스트로 쪼갭니다. add_node·add_edge만 수동, 나머지는 자동입니다.
> 3. 수동 목록은 `batch_approval` 이벤트로 클라이언트에 카드를 띄우고, `waitForApproval(sessionId)`가 차단 호출로 사용자 응답을 받을 때까지 대기합니다. 어댑터가 InMemory면 Promise, Postgres면 500ms 폴링입니다.
> 4. 승인된 것만 `tool.execute()` 호출, 결과를 `role: "tool"` 메시지로 history에 push해서 LLM이 다음 이터레이션에서 볼 수 있게 합니다. 거부된 건 `"사용자가 거부함"` 문자열을 똑같이 push해서 LLM이 대안을 제시하도록 유도합니다.
>
> 최대 5 이터레이션, 그 안에 tool_calls가 비어 있으면 `done`을 yield하고 종료합니다.

**예상 follow-up 질문과 답:**

| 질문 | 답변 줄거리 |
|---|---|
| 왜 LangChain·LangGraph 안 썼나? | 승인-차단을 루프 한복판에 끼우려면 framework가 추상화한 step 경계가 오히려 방해. "tool 결과를 history에 어떻게 넣을지" "거부 시 LLM에게 뭐라고 말할지"를 직접 컨트롤하고 싶었음. |
| 5-iteration 한도는 왜? | OpenAI tool-use는 LLM이 한 번에 다 못 정하면 재귀 호출해야 함. 사용자 한 발화당 비용·지연을 안 폭주시키려는 안전망. 실제로는 보통 1~2 iteration에서 끝남. |
| InMemory vs Postgres는 언제? | Vercel은 서버리스라 인스턴스가 매번 다를 수 있음. 사용자가 승인 카드 띄운 인스턴스 ≠ 응답 받는 인스턴스일 수 있어서 Postgres가 필요. 로컬은 단일 프로세스니까 In-Memory가 빠름. `APPROVAL_STORE` 환경변수로 선택. |
| 폴링 말고 LISTEN/NOTIFY 안 쓴 이유? | Postgres 풀이 transaction-pooled(pgBouncer)라 LISTEN이 안정적이지 않음. 500ms 폴링은 사용자가 카드 보고 클릭하는 데 어차피 초 단위 걸려서 체감 차이 없음. |
| 거부 시 "사용자가 거부함"을 LLM에게 주는 이유? | 빈 결과로 두면 LLM이 같은 tool을 다시 호출함. 거부 사실을 명시해야 다음 iteration에서 다른 행동(설명 추가, 대안 제시)을 함. |

---

## 3. 시간 남으면 추가로 어필할 포인트

1. **출처 추적** (`/api/nodes/[id]/sources`) — 노드 클릭 시 매핑된 chunk를 보여주는데, 노드 라벨 토큰을 chunk 텍스트에서 `<mark>`로 highlight. 챗봇이 만든 노드가 환각인지 즉시 검증 가능.
2. **Cold-start 재시도** (`lib/pipeline/process-document.ts`) — Cloud Run 콜드스타트 대비 deepen-py 핸드오프는 5xx/네트워크 에러만 3회 지수 backoff. 실패해도 status=ready로 graceful degrade.
3. **두 트랙 운영의 이유** — 1차 추출은 사용자 응답성, 후처리는 LLM 품질 — 한 모델·한 프롬프트로 둘 다 만족 불가. 비용도 mini vs full-size로 분리.

---

## 4. 절대 하지 말 것

- "AI를 좋아해서…" — 추상적 동기는 컷
- "LangChain 잘 안다" — 안 쓴 게 셀링 포인트인데 모순
- 코드 보여달라면 `runner.ts` 47~50줄 (메인 루프 진입)부터 보여주기. `approval-store.ts`는 InMemory class 끝나는 65줄까지 보여주면 어댑터 분리가 직관적으로 전달됨.
