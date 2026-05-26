"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"

import { getSupabaseBrowserClient } from "@/lib/supabase/client"

type DocStatus =
  | "uploaded"
  | "parsing"
  | "extracting"
  | "judging"
  | "summarizing"
  | "ready"
  | "failed"

interface DocumentRow {
  id: string
  title: string
  status: DocStatus
  errorMessage: string | null
  pageCount: number | null
  createdAt: string
}

const STATUS_LABEL: Record<DocStatus, string> = {
  uploaded: "업로드됨",
  parsing: "파싱 중",
  extracting: "노드 추출 중",
  judging: "노드 심사 중",
  summarizing: "요약 생성 중",
  ready: "완료",
  failed: "실패",
}

const STATUS_COLOR: Record<DocStatus, string> = {
  uploaded: "text-neutral-500",
  parsing: "text-blue-600",
  extracting: "text-blue-600",
  judging: "text-blue-600",
  summarizing: "text-blue-600",
  ready: "text-green-700",
  failed: "text-red-600",
}

// 진행 단계 순서 — stepper 표시용.
const PROGRESS_STEPS: DocStatus[] = [
  "uploaded",
  "parsing",
  "extracting",
  "judging",
  "summarizing",
  "ready",
]

const IN_PROGRESS_STATUSES: DocStatus[] = [
  "uploaded",
  "parsing",
  "extracting",
  "judging",
  "summarizing",
]

function isInProgress(status: DocStatus) {
  return IN_PROGRESS_STATUSES.includes(status)
}

function ProgressBar({ status }: { status: DocStatus }) {
  if (status === "failed") return null
  const idx = PROGRESS_STEPS.indexOf(status)
  if (idx < 0) return null
  const pct = ((idx + 1) / PROGRESS_STEPS.length) * 100
  return (
    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-neutral-100">
      <div
        className={
          "h-full transition-all duration-500 " +
          (status === "ready" ? "bg-green-500" : "bg-blue-500")
        }
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export default function DocumentsPage() {
  const [docs, setDocs] = useState<DocumentRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [realtimeOk, setRealtimeOk] = useState<boolean>(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/documents", { cache: "no-store" })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const raw = (await res.json()) as { documents: DocumentRow[] }
      setDocs(raw.documents)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void load()

    // 폴링 폴백 — Realtime 못 받아도 진행률이 따라잡힌다.
    // 진행 중 문서가 있으면 5초, 없으면 30초.
    let pollMs = 30_000
    let intervalId: ReturnType<typeof setInterval> | null = null
    const startPolling = (ms: number) => {
      if (intervalId) clearInterval(intervalId)
      pollMs = ms
      intervalId = setInterval(() => void load(), ms)
    }
    startPolling(30_000)

    // Realtime — documents 테이블 INSERT/UPDATE 발생 시 즉시 새로고침.
    let unsub: (() => void) | null = null
    try {
      const supabase = getSupabaseBrowserClient()
      const channel = supabase
        .channel("documents-status")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "documents" },
          () => {
            void load()
          },
        )
        .subscribe((status) => {
          setRealtimeOk(status === "SUBSCRIBED")
        })
      unsub = () => {
        void supabase.removeChannel(channel)
      }
    } catch (e) {
      // env가 없거나 client 생성 실패 → 폴링만으로 동작.
      console.warn("[documents] realtime subscribe failed", e)
    }

    return () => {
      if (intervalId) clearInterval(intervalId)
      if (unsub) unsub()
    }
  }, [load])

  // 진행 중 문서가 있으면 폴링 간격을 짧게.
  useEffect(() => {
    if (!docs) return
    const anyInProgress = docs.some((d) => isInProgress(d.status))
    // 간격 조정은 effect 외부에서 다시 인터벌을 만드는 게 정석이지만,
    // 무거운 refactor 없이 진행 중이면 추가 fetch 한 번 더.
    if (anyInProgress) {
      const t = setTimeout(() => void load(), 5_000)
      return () => clearTimeout(t)
    }
  }, [docs, load])

  const handleDelete = useCallback(
    async (id: string, title: string) => {
      if (
        !window.confirm(
          `"${title}"을 삭제하시겠어요?\n이 문서에만 속한 노드·엣지도 함께 삭제됩니다.`,
        )
      ) {
        return
      }
      setDeletingId(id)
      try {
        const res = await fetch(`/api/documents/${id}`, { method: "DELETE" })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        await load()
      } catch (e) {
        alert(`삭제 실패: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        setDeletingId(null)
      }
    },
    [load],
  )

  return (
    <main className="min-h-screen bg-neutral-100">
      <div className="max-w-3xl mx-auto p-3 md:p-6 space-y-3">
        <header className="rounded-2xl shadow-sm bg-white px-6 py-4 flex items-center justify-between">
          <h1 className="text-base font-semibold">내 문서</h1>
          <div className="flex items-center gap-4 text-sm">
            <span
              className={
                "text-xs " +
                (realtimeOk ? "text-green-700" : "text-neutral-400")
              }
              title={
                realtimeOk
                  ? "Realtime 연결됨 — 상태가 즉시 갱신됩니다"
                  : "Realtime 미연결 — 폴링으로 갱신 중"
              }
            >
              {realtimeOk ? "● live" : "○ polling"}
            </span>
            <Link href="/upload" className="text-neutral-700 underline">
              새 업로드
            </Link>
            <Link href="/graph" className="text-neutral-600 underline">
              그래프
            </Link>
          </div>
        </header>

        <div className="rounded-2xl shadow-sm bg-white px-6 py-6">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              로드 실패: {error}
            </div>
          )}

          {docs === null && !error && (
            <div className="text-sm text-neutral-500">불러오는 중…</div>
          )}

          {docs && docs.length === 0 && (
            <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center">
              <p className="text-neutral-600 text-sm mb-3">
                아직 업로드한 문서가 없습니다.
              </p>
              <Link
                href="/upload"
                className="inline-block text-sm underline text-neutral-900"
              >
                첫 문서 업로드하기
              </Link>
            </div>
          )}

          {docs && docs.length > 0 && (
            <ul className="divide-y divide-neutral-200">
              {docs.map((d) => (
                <li
                  key={d.id}
                  className="flex items-start justify-between px-4 py-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{d.title}</div>
                    <div className="text-xs text-neutral-500 mt-0.5 flex items-center gap-2">
                      <span className={STATUS_COLOR[d.status]}>
                        {isInProgress(d.status) && (
                          <span className="inline-block mr-1 h-2 w-2 animate-pulse rounded-full bg-current align-middle" />
                        )}
                        {STATUS_LABEL[d.status]}
                      </span>
                      {d.pageCount != null && <span>· {d.pageCount}쪽</span>}
                      <span>
                        · {new Date(d.createdAt).toLocaleString("ko-KR")}
                      </span>
                    </div>
                    {isInProgress(d.status) && <ProgressBar status={d.status} />}
                    {d.status === "failed" && d.errorMessage && (
                      <div className="text-xs text-red-600 mt-1 truncate">
                        {d.errorMessage}
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => handleDelete(d.id, d.title)}
                    disabled={deletingId === d.id}
                    className="ml-4 shrink-0 text-xs text-red-600 hover:text-red-800 disabled:text-neutral-400"
                  >
                    {deletingId === d.id ? "삭제 중…" : "삭제"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </main>
  )
}
