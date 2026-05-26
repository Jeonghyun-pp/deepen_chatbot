"use client";

import { memo, useState } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Pencil,
  Check,
  X as XIcon,
} from "lucide-react";
import type { GraphNode } from "../../_data/types";
import { NODE_COLORS, TYPE_LABELS } from "../../_data/colors";
import { useWhiteboardStore } from "../../_store/whiteboardStore";
import { useGraphStore } from "../../_store/graphStore";

// Whiteboard 카드 노드. 내용을 인라인으로 보여주고, 펼침/접힘 토글 + 편집 지원.
// Phase 4에서 펼침 상태는 whiteboardStore.expanded에 영속됨.
// C4: 펼친 상태에서 ✏️ 클릭 → tldr·content textarea 편집 → PATCH /api/nodes/[id]

export type CardNodeData = {
  node: GraphNode;
};

function CardNodeComponent({ id, data, selected }: NodeProps) {
  const node = (data as CardNodeData).node;
  const expanded = useWhiteboardStore((s) => !!s.expanded[id]);
  const toggleExpanded = useWhiteboardStore((s) => s.toggleExpanded);
  const sections = useWhiteboardStore((s) => s.sections);
  const assignNodeToSection = useWhiteboardStore((s) => s.assignNodeToSection);
  const upsertNode = useGraphStore((s) => s.upsertNode);
  const [menuOpen, setMenuOpen] = useState(false);

  // 인라인 편집 상태
  const [editing, setEditing] = useState(false);
  const [draftTldr, setDraftTldr] = useState(node.tldr ?? "");
  const [draftContent, setDraftContent] = useState(node.content ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const typeColor = NODE_COLORS[node.type];
  const typeLabel = TYPE_LABELS[node.type];
  const currentSection = sections.find((s) => s.nodeIds.includes(id));

  const handleStyle = {
    width: 10,
    height: 10,
    background: "#2563eb",
    border: "2px solid #fff",
    opacity: 0,
    transition: "opacity 120ms",
  } as const;

  const startEdit = () => {
    setDraftTldr(node.tldr ?? "");
    setDraftContent(node.content ?? "");
    setSaveError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setSaveError(null);
  };

  const saveEdit = async () => {
    if (saving) return;
    const nextTldr = draftTldr.trim();
    const nextContent = draftContent;
    if (nextTldr === (node.tldr ?? "") && nextContent === (node.content ?? "")) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/nodes/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tldr: nextTldr || null,
          content: nextContent,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // store 갱신 — 다른 뷰(Reagraph, RightPanel)에서도 즉시 반영.
      upsertNode(id, (prev) => ({
        ...prev,
        tldr: nextTldr || undefined,
        content: nextContent,
      }));
      setEditing(false);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "save_failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="rounded-lg border bg-white transition-shadow group"
      style={{
        width: expanded ? 320 : 240,
        borderColor: selected ? "#2563eb" : "#e5e7eb",
        boxShadow: selected
          ? "0 0 0 3px rgba(37,99,235,0.15)"
          : "0 1px 2px rgba(0,0,0,0.04)",
      }}
    >
      <Handle id="t" type="target" position={Position.Top} className="!opacity-0 group-hover:!opacity-100" style={handleStyle} />
      <Handle id="b" type="source" position={Position.Bottom} className="!opacity-0 group-hover:!opacity-100" style={handleStyle} />
      <Handle id="l" type="target" position={Position.Left} className="!opacity-0 group-hover:!opacity-100" style={handleStyle} />
      <Handle id="r" type="source" position={Position.Right} className="!opacity-0 group-hover:!opacity-100" style={handleStyle} />

      {/* Header strip */}
      <div
        className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-border/60 text-[10px] font-medium uppercase tracking-wide"
        style={{ color: typeColor }}
      >
        <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: typeColor }} />
        <span>{typeLabel}</span>
        {currentSection && (
          <span
            className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-normal normal-case tracking-normal"
            style={{ background: `${currentSection.color}26`, color: currentSection.color }}
            title={`섹션: ${currentSection.title}`}
          >
            {currentSection.title}
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5 relative">
          {expanded && !editing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startEdit();
              }}
              className="flex items-center justify-center w-5 h-5 rounded hover:bg-gray-100 text-gray-500"
              title="내용 편집"
            >
              <Pencil size={11} />
            </button>
          )}
          {sections.length > 0 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                }}
                className="flex items-center justify-center w-5 h-5 rounded hover:bg-gray-100 text-gray-500"
                title="섹션에 추가/제거"
              >
                <FolderPlus size={12} />
              </button>
              {menuOpen && (
                <div className="absolute top-6 right-0 min-w-[140px] bg-white border border-border rounded shadow-lg py-1 z-50 text-text">
                  {sections.map((sec) => {
                    const isIn = sec.nodeIds.includes(id);
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          assignNodeToSection(id, isIn ? null : sec.id);
                          setMenuOpen(false);
                        }}
                        className="w-full text-left px-2 py-1 text-[11px] normal-case tracking-normal font-normal hover:bg-gray-50 flex items-center gap-1.5"
                      >
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: sec.color }} />
                        <span className="flex-1 truncate">{sec.title}</span>
                        {isIn && <span className="text-[9px]">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (editing) cancelEdit();
              toggleExpanded(id);
            }}
            className="flex items-center justify-center w-5 h-5 rounded hover:bg-gray-100 text-gray-500"
            aria-label={expanded ? "접기" : "펼치기"}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </div>
      </div>

      {/* Title */}
      <div className="px-3 pt-2 pb-1">
        <div className="text-sm font-semibold text-text leading-snug line-clamp-2">
          {node.label}
        </div>
      </div>

      {/* tldr preview (collapsed) */}
      {!expanded && node.tldr && (
        <div className="px-3 pb-2 text-[11px] text-text-muted leading-relaxed line-clamp-2">
          {node.tldr}
        </div>
      )}

      {/* Meta (paper) — collapsed */}
      {!expanded && node.meta && (
        <div className="px-3 pb-2 text-[10px] text-text-muted flex items-center gap-1.5 flex-wrap">
          {node.meta.authors && <span>{node.meta.authors}</span>}
          {node.meta.year && <span>· {node.meta.year}</span>}
          {typeof node.meta.citations === "number" && (
            <span>· {node.meta.citations}회 인용</span>
          )}
        </div>
      )}

      {/* Expanded */}
      {expanded && (
        <div className="px-3 pb-3">
          {editing ? (
            // nodrag / nowheel — React Flow가 textarea에서 캔버스 이벤트 가로채지 않게.
            <div className="nodrag nowheel space-y-2" onClick={(e) => e.stopPropagation()}>
              <div>
                <label className="block text-[10px] font-semibold text-text-muted mb-1">tldr (한두 줄 요약)</label>
                <textarea
                  value={draftTldr}
                  onChange={(e) => setDraftTldr(e.target.value)}
                  rows={2}
                  className="w-full text-[11px] rounded border border-border bg-white p-2 outline-none focus:border-blue-500"
                  placeholder="이 노드의 한두 줄 요약"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-text-muted mb-1">content (메모/설명)</label>
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={6}
                  className="w-full text-[12px] rounded border border-border bg-white p-2 outline-none focus:border-blue-500 resize-y"
                  placeholder="자유 메모 — 학습 노트, 인용, 의문점 등"
                />
              </div>
              {saveError && (
                <div className="text-[10px] text-red-600">저장 실패: {saveError}</div>
              )}
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={cancelEdit}
                  disabled={saving}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-text-muted hover:bg-gray-100 disabled:opacity-50"
                >
                  <XIcon size={11} /> 취소
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  disabled={saving}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Check size={11} /> {saving ? "저장 중…" : "저장"}
                </button>
              </div>
            </div>
          ) : (
            <>
              {node.tldr && (
                <div className="text-[11px] text-text-muted italic mb-2 leading-relaxed">
                  {node.tldr}
                </div>
              )}
              {node.content && (
                <div className="text-[12px] text-text leading-relaxed whitespace-pre-wrap max-h-[280px] overflow-y-auto">
                  {node.content}
                </div>
              )}
              {!node.content && !node.tldr && (
                <div className="text-[11px] text-text-muted italic">
                  내용이 비어 있어요. ✏️ 로 메모를 추가하세요.
                </div>
              )}
              {node.meta && (
                <div className="mt-2 pt-2 border-t border-border/60 text-[10px] text-text-muted space-y-0.5">
                  {node.meta.authors && (
                    <div><span className="font-medium">저자:</span> {node.meta.authors}</div>
                  )}
                  {node.meta.year && (
                    <div><span className="font-medium">연도:</span> {node.meta.year}</div>
                  )}
                  {typeof node.meta.citations === "number" && (
                    <div><span className="font-medium">인용:</span> {node.meta.citations}회</div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(CardNodeComponent);
