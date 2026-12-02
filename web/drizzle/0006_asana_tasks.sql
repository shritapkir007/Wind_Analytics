CREATE TABLE "asana_tasks" (
	"board" text NOT NULL,
	"gid" text NOT NULL,
	"name" text NOT NULL,
	"section" text NOT NULL,
	"tracker" text,
	"stage" text,
	"inspection_type" text,
	"client" text,
	"region" text,
	"country" text,
	"analysis_team" text,
	"site" text,
	"wtg" text,
	"status" text,
	"hold_reason" text,
	"qi_status" text,
	"due_on" date,
	"created_on" date,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "asana_tasks_board_gid_pk" PRIMARY KEY("board","gid")
);
--> statement-breakpoint
CREATE INDEX "asana_tasks_tracker_idx" ON "asana_tasks" USING btree ("tracker","stage");