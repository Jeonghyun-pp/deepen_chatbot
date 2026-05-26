import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { nodes } from "@/lib/db/schema"
import { apiError, withAuth } from "@/lib/api/handler"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * 노드 단건 삭제.
 * edges (source/target FK), chunk_node_mappings (node_id FK) 는 schema cascade로 자동 정리.
 */
export const DELETE = withAuth<{ id: string }>(
  "DELETE /api/nodes/[id]",
  async (_request, { user, params }) => {
    const { id } = params
    if (!id) return apiError.badRequest("id_required")

    const deleted = await db
      .delete(nodes)
      .where(and(eq(nodes.id, id), eq(nodes.userId, user.id)))
      .returning({ id: nodes.id })

    if (deleted.length === 0) return apiError.notFound()

    return Response.json({ ok: true, id: deleted[0].id })
  },
)

/**
 * 노드 부분 수정. C4 — 사용자 인라인 메모/콘텐츠 편집.
 * Body: { label?, tldr?, content? }  (label은 빈 문자열 거부)
 */
export const PATCH = withAuth<{ id: string }>(
  "PATCH /api/nodes/[id]",
  async (request, { user, params }) => {
    const { id } = params
    if (!id) return apiError.badRequest("id_required")

    const body = (await request.json()) as Partial<{
      label: string
      tldr: string | null
      content: string
    }>

    const patch: Record<string, unknown> = {}
    if (typeof body.label === "string") {
      const t = body.label.trim()
      if (!t) return apiError.badRequest("label_empty")
      patch.label = t
    }
    if (typeof body.tldr === "string" || body.tldr === null) {
      patch.tldr = body.tldr
    }
    if (typeof body.content === "string") {
      patch.content = body.content
    }
    if (Object.keys(patch).length === 0) return apiError.badRequest("no_changes")

    const [updated] = await db
      .update(nodes)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(nodes.id, id), eq(nodes.userId, user.id)))
      .returning()

    if (!updated) return apiError.notFound()

    return Response.json(updated)
  },
)
