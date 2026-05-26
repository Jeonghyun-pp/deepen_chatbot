// 가장 최근 ready 상태 문서 5개 나열 — Python LangGraph 테스트용.
// 사용: node --env-file=.env.local scripts/list-ready-docs.mjs

import postgres from "postgres"

const sql = postgres(process.env.DATABASE_URL, { prepare: false })

const rows = await sql`
  select id::text, title, status::text as status,
         length(summary) as summary_len,
         to_char(created_at, 'YYYY-MM-DD HH24:MI') as created_at
    from documents
   where status = 'ready'
   order by created_at desc
   limit 5
`

console.table(rows)
await sql.end()
