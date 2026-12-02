CREATE TABLE "asana_defects" (
	"gid" text NOT NULL,
	"board" text NOT NULL,
	"name" text NOT NULL,
	"logged_on" date NOT NULL,
	"analyst" text,
	"work_type" text,
	"severity" text,
	"defect_type" text,
	"wtg" text,
	"reviewed" boolean NOT NULL,
	"section" text,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "asana_defects_board_gid_pk" PRIMARY KEY("board","gid")
);
--> statement-breakpoint
CREATE INDEX "asana_defects_logged_idx" ON "asana_defects" USING btree ("board","logged_on");