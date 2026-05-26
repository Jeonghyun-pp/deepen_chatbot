/**
 * HITL 승인 큐 — 호환성 wrapper.
 *
 * 실제 구현은 lib/agent/approval-store.ts의 어댑터 패턴.
 * 기본은 in-memory (로컬·단일 인스턴스).
 * Vercel 등 serverless에 배포 시 APPROVAL_STORE=postgres + 0004 마이그레이션.
 */

import { getApprovalStore, type Decisions } from "./approval-store"

export function waitForApproval(sessionId: string): Promise<Decisions> {
  return getApprovalStore().wait(sessionId)
}

export async function resolveApproval(
  sessionId: string,
  decisions: Decisions,
): Promise<boolean> {
  return getApprovalStore().resolve(sessionId, decisions)
}
