"use client"

import { useEffect, useMemo, useState } from "react"

interface Source {
  id: string
  content: string
  contentType: "text" | "equation_placeholder" | "figure_placeholder"
  pageStart: number | null
  pageEnd: number | null
  ordinal: number
  documentId: string
  documentTitle: string
}

interface SourcesResponse {
  node?: { label: string; tldr: string | null }
  sources: Source[]
}

// 정규식 안전한 escape — label에 특수문자가 들어와도 깨지지 않게.
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// 노드 라벨에서 의미있는 토큰(2글자 이상)을 뽑아 highlight용 패턴 생성.
function buildHighlightPattern(label: string): RegExp | null {
  const tokens = label
    .split(/[\s,()\/·]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
  if (tokens.length === 0) return null
  // 가장 긴 토큰부터 매칭 (긴 매칭 우선).
  tokens.sort((a, b) => b.length - a.length)
  const pattern = tokens.map(escapeRegex).join("|")
  return new RegExp(`(${pattern})`, "gi")
}

function Highlighted({
  text,
  pattern,
}: {
  text: string
  pattern: RegExp | null
}) {
  if (!pattern) return <>{text}</>
  // split은 capture group을 포함해 반환 — 매칭된 토큰을 그대로 분리 가능.
  const parts = text.split(pattern)
  return (
    <>
      {parts.map((part, i) =>
        pattern.test(part) ? (
          <mark key={i} className="bg-yellow-400/30 text-yellow-100 rounded px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

export default function NodeSources({ nodeId }: { nodeId: string }) {
  const [data, setData] = useState<SourcesResponse | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "error" | "empty">(
    "loading",
  )
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    setState("loading")
    setExpanded(new Set())
    ;(async () => {
      try {
        const res = await fetch(`/api/nodes/${nodeId}/sources`, {
          credentials: "include",
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as SourcesResponse
        if (cancelled) return
        setData(json)
        setState(json.sources.length === 0 ? "empty" : "ready")
      } catch {
        if (!cancelled) setState("error")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [nodeId])

  const pattern = useMemo(
    () => (data?.node?.label ? buildHighlightPattern(data.node.label) : null),
    [data?.node?.label],
  )

  if (state === "loading") {
    return (
      <div className="px-4 py-3 border-b border-white/10">
        <h4 className="text-xs font-bold mb-2 text-white/50">출처</h4>
        <p className="text-xs text-white/50">불러오는 중...</p>
      </div>
    )
  }

  if (state === "empty") {
    return (
      <div className="px-4 py-3 border-b border-white/10">
        <h4 className="text-xs font-bold mb-2 text-white/50">출처</h4>
        <p className="text-xs text-white/50">
          수동으로 추가된 노드 — 연결된 출처 chunk 없음
        </p>
      </div>
    )
  }

  if (state === "error" || !data) return null

  const sources = data.sources

  // 문서별 그룹핑 + 그룹 내 ordinal 순서 보장 (서버에서 이미 정렬됨)
  const byDoc = new Map<string, { title: string; items: Source[] }>()
  for (const s of sources) {
    if (!byDoc.has(s.documentId)) {
      byDoc.set(s.documentId, { title: s.documentTitle, items: [] })
    }
    byDoc.get(s.documentId)!.items.push(s)
  }

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="px-4 py-3 border-b border-white/10 space-y-3">
      <h4 className="text-xs font-bold text-white/50">
        출처 ({sources.length})
      </h4>
      {[...byDoc.values()].map((group) => (
        <div key={group.title} className="space-y-1.5">
          <p className="text-[11px] font-semibold text-white/75 truncate">
            {group.title}
          </p>
          <ul className="space-y-1">
            {group.items.map((s, idx) => {
              const isExpanded = expanded.has(s.id)
              return (
                <li
                  key={s.id}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-1.5 text-[10px] text-white/50 mb-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-white/60">
                        #{idx + 1}
                      </span>
                      {s.pageStart != null && (
                        <span>
                          p.{s.pageStart}
                          {s.pageEnd != null && s.pageEnd !== s.pageStart
                            ? `–${s.pageEnd}`
                            : ""}
                        </span>
                      )}
                      <span className="text-white/40">· chunk {s.ordinal}</span>
                      {s.contentType !== "text" && (
                        <span className="rounded bg-yellow-400/15 text-yellow-300 px-1">
                          {s.contentType === "equation_placeholder"
                            ? "수식 미지원"
                            : "figure 미지원"}
                        </span>
                      )}
                    </div>
                    {s.content.length > 200 && (
                      <button
                        type="button"
                        onClick={() => toggle(s.id)}
                        className="text-white/60 hover:text-white underline-offset-2 hover:underline"
                      >
                        {isExpanded ? "접기" : "전체"}
                      </button>
                    )}
                  </div>
                  <p
                    className={
                      "text-[11px] leading-relaxed text-white/90 " +
                      (isExpanded ? "" : "line-clamp-3")
                    }
                  >
                    <Highlighted text={s.content} pattern={pattern} />
                  </p>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
