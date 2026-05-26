ALTER TYPE "public"."document_status" ADD VALUE 'judging' BEFORE 'ready';--> statement-breakpoint
ALTER TYPE "public"."document_status" ADD VALUE 'summarizing' BEFORE 'ready';--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"suite" text NOT NULL,
	"fixture" text NOT NULL,
	"precision_score" real,
	"recall_score" real,
	"halluc_rate" real,
	"dedup_coll" real,
	"meta" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "nodes" ADD COLUMN "judge_verdict" jsonb;