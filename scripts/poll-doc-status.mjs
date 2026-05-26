// 가장 최근 문서의 상태/요약을 2초마다 폴링. Ctrl+C로 중단.
// 사용: node --env-file=.env.local scripts/poll-doc-status.mjs

import postgres from "postgres"

const sql = postgres(process.env.DATABASE_URL, { prepare: false })

console.log("polling latest document status (Ctrl+C to stop)...")
console.log("time       status       summary_len  title")

let last = ""

const tick = async () => {
  try {
    const rows = await sql`
      select status::text as status,
             coalesce(length(summary), 0) as summary_len,
             title
        from documents
       order by created_at desc
       limit 1
    `
    if (rows.length === 0) {
      console.log("(no documents)")
      return
    }
    const r = rows[0]
    const line = `${new Date().toISOString().slice(11, 19)}  ${r.status.padEnd(12)} ${String(r.summary_len).padStart(11)}  ${r.title}`
    if (line !== last) {
      console.log(line)
      last = line
    }
  } catch (e) {
    console.error("poll error:", e.message)
  }
}

const id = setInterval(tick, 2000)
await tick()

process.on("SIGINT", async () => {
  clearInterval(id)
  await sql.end()
  console.log("\nstopped.")
  process.exit(0)
})
