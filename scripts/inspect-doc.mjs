// 특정 문서의 정보 조회 — judge_verdict 통계 포함.
// 사용: node --env-file=.env.local scripts/inspect-doc.mjs <document-uuid>

import postgres from "postgres"

const docId = process.argv[2]
if (!docId) {
  console.error("usage: node scripts/inspect-doc.mjs <document-uuid>")
  process.exit(1)
}

const sql = postgres(process.env.DATABASE_URL, { prepare: false })

const doc = await sql`
  select id::text, title, status::text as status,
         summary,
         length(summary) as summary_len,
         to_char(created_at, 'YYYY-MM-DD HH24:MI') as created_at
    from documents
   where id = ${docId}
`
if (doc.length === 0) {
  console.error("not found:", docId)
  await sql.end()
  process.exit(1)
}
console.log("=== document ===")
console.log(doc[0])

const verdicts = await sql`
  select coalesce(n.judge_verdict->>'decision', 'no_verdict') as decision,
         count(*)::int as n
    from nodes n
    join chunk_node_mappings m on m.node_id = n.id
    join chunks c on c.id = m.chunk_id
   where c.document_id = ${docId}
   group by 1
   order by n desc
`
console.log("\n=== judge verdict distribution ===")
console.table(verdicts)

const tokenUsage = await sql`
  select source, model,
         sum(total_tokens)::int as total_tokens,
         count(*)::int as calls
    from token_usage
   where meta->>'document_id' = ${docId}
   group by source, model
   order by source
`
console.log("\n=== token usage for this document ===")
console.table(tokenUsage)

await sql.end()
