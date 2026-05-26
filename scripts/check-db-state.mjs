import { config } from "dotenv"
import postgres from "postgres"

config({ path: ".env.local" })

const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false })

try {
  const tables = await sql`
    select table_name from information_schema.tables
    where table_schema='public' order by table_name
  `
  console.log("TABLES:", tables.map((t) => t.table_name).join(", ") || "(none)")

  const tableNames = tables.map((t) => t.table_name)
  if (tableNames.includes("users")) {
    const u = await sql`select count(*)::int as n from users`
    console.log("users rows:", u[0].n)
  }
  if (tableNames.includes("documents")) {
    const d = await sql`select count(*)::int as n from documents`
    console.log("documents rows:", d[0].n)
  }
  if (tableNames.includes("nodes")) {
    const n = await sql`select count(*)::int as n from nodes`
    console.log("nodes rows:", n[0].n)
  }
  if (tableNames.includes("pending_approvals")) {
    const p = await sql`select count(*)::int as n from pending_approvals`
    console.log("pending_approvals rows:", p[0].n)
  }

  const buckets = await sql`select id from storage.buckets order by id`
  console.log("STORAGE_BUCKETS:", buckets.map((b) => b.id).join(", ") || "(none)")

  const pub = await sql`
    select schemaname, tablename
    from pg_publication_tables
    where pubname = 'supabase_realtime'
    order by tablename
  `
  console.log("REALTIME_PUB:", pub.map((p) => `${p.schemaname}.${p.tablename}`).join(", ") || "(none)")
} catch (e) {
  console.log("ERR:", e.message)
} finally {
  await sql.end()
}
