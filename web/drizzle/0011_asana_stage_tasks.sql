CREATE TABLE "asana_stage_tasks" (
	"gid" text PRIMARY KEY NOT NULL,
	"stage" text NOT NULL,
	"parent_gid" text,
	"wtg_name" text,
	"inspection_type" text,
	"team" text,
	"section" text,
	"status" text,
	"assignee" text,
	"assignee_email" text,
	"assigned_on" date,
	"created_on" date,
	"due_on" date,
	"completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"completed_on" date,
	"synced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "asana_stage_done_idx" ON "asana_stage_tasks" USING btree ("completed_on");--> statement-breakpoint
CREATE INDEX "asana_stage_open_idx" ON "asana_stage_tasks" USING btree ("completed","stage");