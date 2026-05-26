-- pending_approvals: HITL 승인 큐 (prod-safe).
-- runner.ts의 waitForApproval이 이 테이블을 polling, /api/agent/approve가 UPDATE.

CREATE TABLE IF NOT EXISTS "pending_approvals" (
  "session_id" text PRIMARY KEY NOT NULL,
  "decisions" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);

CREATE INDEX IF NOT EXISTS "pending_approvals_expires_idx"
  ON "pending_approvals" ("expires_at");
