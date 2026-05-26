/**
 * ApprovalStore — HITL 승인 큐 추상화.
 *
 * 두 어댑터:
 *   - InMemoryApprovalStore: 로컬/단일 인스턴스 전용. 단순 Map + Promise.
 *   - PostgresApprovalStore: serverless/다중 인스턴스 호환. pending_approvals
 *     테이블에 행을 만들고, resolve는 같은 행을 UPDATE, wait은 polling.
 *
 * 선택은 `APPROVAL_STORE` env (`memory` | `postgres`)로. 기본 = memory.
 * 프로덕션(Vercel 등)에 배포 시 `APPROVAL_STORE=postgres` 권장 — 그렇지 않으면
 * resolve 한 인스턴스의 Promise가 wait 인스턴스에 닿지 않아 영영 timeout.
 */

import { and, eq, lt } from "drizzle-orm"

import { db } from "@/lib/db"
import { pendingApprovals } from "@/lib/db/schema"

export type Decisions = Record<string, boolean>

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000 // 5분
const POSTGRES_POLL_MS = 500

export interface ApprovalStore {
  wait(sessionId: string, timeoutMs?: number): Promise<Decisions>
  resolve(sessionId: string, decisions: Decisions): Promise<boolean>
}

// --------------------------------------------------
// In-memory adapter — 단일 프로세스 전용.
// --------------------------------------------------

type Pending = {
  resolve: (d: Decisions) => void
  timeout: ReturnType<typeof setTimeout>
}

export class InMemoryApprovalStore implements ApprovalStore {
  private pending = new Map<string, Pending>()

  wait(sessionId: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Decisions> {
    return new Promise((resolve) => {
      // 기존 entry는 빈 decisions로 닫고 새것을 등록.
      const existing = this.pending.get(sessionId)
      if (existing) {
        clearTimeout(existing.timeout)
        existing.resolve({})
      }
      const timeout = setTimeout(() => {
        this.pending.delete(sessionId)
        resolve({})
      }, timeoutMs)
      this.pending.set(sessionId, { resolve, timeout })
    })
  }

  async resolve(sessionId: string, decisions: Decisions): Promise<boolean> {
    const entry = this.pending.get(sessionId)
    if (!entry) return false
    clearTimeout(entry.timeout)
    this.pending.delete(sessionId)
    entry.resolve(decisions)
    return true
  }
}

// --------------------------------------------------
// Postgres adapter — serverless/다중 인스턴스 호환.
// --------------------------------------------------

export class PostgresApprovalStore implements ApprovalStore {
  async wait(sessionId: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Decisions> {
    const start = Date.now()
    const expiresAt = new Date(start + timeoutMs)

    // 이전 행이 남아 있을 수 있어 upsert로 시작.
    await db
      .insert(pendingApprovals)
      .values({ sessionId, decisions: null, expiresAt })
      .onConflictDoUpdate({
        target: pendingApprovals.sessionId,
        set: { decisions: null, expiresAt, createdAt: new Date() },
      })

    // Polling 루프 — resolve 쪽에서 decisions가 채워질 때까지.
    while (Date.now() - start < timeoutMs) {
      const rows = await db
        .select({ decisions: pendingApprovals.decisions })
        .from(pendingApprovals)
        .where(eq(pendingApprovals.sessionId, sessionId))
        .limit(1)
      if (rows.length === 0) {
        // 누가 행을 지움 → 거부로 간주.
        return {}
      }
      const decisions = rows[0].decisions
      if (decisions) {
        // 소비 후 정리.
        await db
          .delete(pendingApprovals)
          .where(eq(pendingApprovals.sessionId, sessionId))
        return decisions
      }
      await new Promise((r) => setTimeout(r, POSTGRES_POLL_MS))
    }

    // 타임아웃 — 행 정리.
    await db
      .delete(pendingApprovals)
      .where(eq(pendingApprovals.sessionId, sessionId))
    return {}
  }

  async resolve(sessionId: string, decisions: Decisions): Promise<boolean> {
    const now = new Date()
    const updated = await db
      .update(pendingApprovals)
      .set({ decisions })
      .where(
        and(
          eq(pendingApprovals.sessionId, sessionId),
          // 만료 안 된 것만.
          lt(pendingApprovals.createdAt, now),
        ),
      )
      .returning({ sessionId: pendingApprovals.sessionId })
    return updated.length > 0
  }
}

// --------------------------------------------------
// Factory — env로 선택.
// --------------------------------------------------

let cached: ApprovalStore | null = null

export function getApprovalStore(): ApprovalStore {
  if (cached) return cached
  const driver = (process.env.APPROVAL_STORE ?? "memory").toLowerCase()
  cached = driver === "postgres" ? new PostgresApprovalStore() : new InMemoryApprovalStore()
  return cached
}

// 테스트용 reset.
export function _resetApprovalStoreForTests() {
  cached = null
}
