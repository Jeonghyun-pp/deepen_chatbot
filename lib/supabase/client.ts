"use client"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

// 브라우저에서 사용하는 Supabase client (anon key) — Realtime 구독 전용.
// service_role 키는 절대 들어오면 안 됨 → 그건 lib/supabase/admin.ts.
//
// Realtime이 동작하려면 Supabase 대시보드에서 documents 테이블의 Realtime을
// 활성화하거나, SQL로:
//   alter publication supabase_realtime add table public.documents;
// 안 켜져 있어도 documents/page.tsx의 폴링 폴백이 상태를 따라잡는다.

let cached: SupabaseClient | null = null

export function getSupabaseBrowserClient(): SupabaseClient {
  if (cached) return cached
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY가 비어 있습니다.",
    )
  }
  cached = createClient(url, anonKey, {
    realtime: { params: { eventsPerSecond: 5 } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return cached
}
