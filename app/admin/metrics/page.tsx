import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { requireUser } from "@/lib/auth/require-user"

export const dynamic = "force-dynamic"

interface TokenRow extends Record<string, unknown> {
  day: string
  source: string
  total_tokens: number
  total_calls: number
}

interface EvalRow extends Record<string, unknown> {
  id: string
  fixture: string
  suite: string
  precision_score: number | null
  recall_score: number | null
  halluc_rate: number | null
  dedup_coll: number | null
  created_at: string
}

interface VerdictRow extends Record<string, unknown> {
  decision: string
  n: number
}

interface DocSummaryRow extends Record<string, unknown> {
  id: string
  title: string
  summary: string | null
  status: string
  created_at: string
}

async function loadMetrics() {
  const [tokenUsage, evals, verdicts, recentDocs] = await Promise.all([
    db.execute<TokenRow>(sql`
      select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day,
             source,
             sum(total_tokens)::int as total_tokens,
             count(*)::int as total_calls
        from token_usage
       where created_at >= now() - interval '14 days'
       group by 1, 2
       order by 1 desc, 2
    `),
    db.execute<EvalRow>(sql`
      select id, fixture, suite,
             precision_score, recall_score, halluc_rate, dedup_coll,
             to_char(created_at, 'YYYY-MM-DD HH24:MI') as created_at
        from eval_runs
       order by created_at desc
       limit 15
    `),
    db.execute<VerdictRow>(sql`
      select coalesce(judge_verdict->>'decision', 'no_verdict') as decision,
             count(*)::int as n
        from nodes
       group by 1
       order by n desc
    `),
    db.execute<DocSummaryRow>(sql`
      select id::text, title, summary, status::text as status,
             to_char(created_at, 'YYYY-MM-DD HH24:MI') as created_at
        from documents
       order by created_at desc
       limit 8
    `),
  ])
  return {
    tokenUsage: tokenUsage as unknown as TokenRow[],
    evals: evals as unknown as EvalRow[],
    verdicts: verdicts as unknown as VerdictRow[],
    recentDocs: recentDocs as unknown as DocSummaryRow[],
  }
}

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—"
  return `${(v * 100).toFixed(1)}%`
}

function fmtNum(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—"
  return v.toLocaleString()
}

export default async function AdminMetricsPage() {
  const { user } = await requireUser()
  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  if (adminEmails.length > 0 && !adminEmails.includes(user.email.toLowerCase())) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <h1 className="text-xl font-semibold">관리자 전용</h1>
        <p className="mt-2 text-sm text-neutral-600">
          이 페이지는 ADMIN_EMAILS에 포함된 계정만 볼 수 있습니다.
        </p>
      </main>
    )
  }

  const { tokenUsage, evals, verdicts, recentDocs } = await loadMetrics()

  return (
    <main className="mx-auto max-w-5xl p-8 space-y-10">
      <header>
        <h1 className="text-2xl font-semibold">/admin/metrics</h1>
        <p className="text-sm text-neutral-500 mt-1">
          토큰 사용량 · eval 결과 · Judge verdict 분포 — Python LangGraph 후처리
          관측용.
        </p>
      </header>

      {/* ============ 토큰 사용량 ============ */}
      <section>
        <h2 className="text-lg font-medium mb-3">
          토큰 사용량 (14일, source별 일자별)
        </h2>
        {tokenUsage.length === 0 ? (
          <p className="text-sm text-neutral-500">기록 없음.</p>
        ) : (
          <div className="overflow-x-auto border border-neutral-200 rounded">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="text-left p-2">날짜</th>
                  <th className="text-left p-2">source</th>
                  <th className="text-right p-2">total tokens</th>
                  <th className="text-right p-2">calls</th>
                </tr>
              </thead>
              <tbody>
                {tokenUsage.map((r, i) => (
                  <tr key={i} className="border-t border-neutral-100">
                    <td className="p-2 font-mono text-xs">{r.day}</td>
                    <td className="p-2">{r.source}</td>
                    <td className="p-2 text-right font-mono">
                      {fmtNum(r.total_tokens)}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {fmtNum(r.total_calls)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ============ Judge verdict 분포 ============ */}
      <section>
        <h2 className="text-lg font-medium mb-3">
          Judge verdict 분포 (전체 nodes)
        </h2>
        {verdicts.length === 0 ? (
          <p className="text-sm text-neutral-500">기록 없음.</p>
        ) : (
          <div className="overflow-x-auto border border-neutral-200 rounded">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="text-left p-2">decision</th>
                  <th className="text-right p-2">n</th>
                </tr>
              </thead>
              <tbody>
                {verdicts.map((r) => (
                  <tr key={r.decision} className="border-t border-neutral-100">
                    <td className="p-2">{r.decision}</td>
                    <td className="p-2 text-right font-mono">{fmtNum(r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ============ Eval runs ============ */}
      <section>
        <h2 className="text-lg font-medium mb-3">최근 eval runs (15)</h2>
        {evals.length === 0 ? (
          <p className="text-sm text-neutral-500">
            아직 eval 결과 없음. POST /eval/run 호출하면 생깁니다.
          </p>
        ) : (
          <div className="overflow-x-auto border border-neutral-200 rounded">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="text-left p-2">when</th>
                  <th className="text-left p-2">suite</th>
                  <th className="text-left p-2">fixture</th>
                  <th className="text-right p-2">precision</th>
                  <th className="text-right p-2">recall</th>
                  <th className="text-right p-2">halluc</th>
                  <th className="text-right p-2">dedup_coll</th>
                </tr>
              </thead>
              <tbody>
                {evals.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-100">
                    <td className="p-2 font-mono text-xs">{r.created_at}</td>
                    <td className="p-2">{r.suite}</td>
                    <td className="p-2">{r.fixture}</td>
                    <td className="p-2 text-right font-mono">
                      {fmtPct(r.precision_score)}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {fmtPct(r.recall_score)}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {fmtPct(r.halluc_rate)}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {fmtPct(r.dedup_coll)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ============ 최근 문서 요약 ============ */}
      <section>
        <h2 className="text-lg font-medium mb-3">최근 문서 요약 (8)</h2>
        {recentDocs.length === 0 ? (
          <p className="text-sm text-neutral-500">아직 문서 없음.</p>
        ) : (
          <ul className="space-y-3">
            {recentDocs.map((d) => (
              <li
                key={d.id}
                className="border border-neutral-200 rounded p-3 text-sm"
              >
                <div className="flex justify-between items-baseline gap-2">
                  <span className="font-medium">{d.title}</span>
                  <span className="text-xs text-neutral-500">
                    {d.status} · {d.created_at}
                  </span>
                </div>
                <p className="text-neutral-700 mt-1">
                  {d.summary || (
                    <span className="text-neutral-400">
                      (요약 없음 — judging/summarizing 미통과)
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
