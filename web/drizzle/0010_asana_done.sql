CREATE TABLE "asana_done" (
	"gid" text PRIMARY KEY NOT NULL,
	"site" text,
	"inspection_type" text,
	"client" text,
	"wtg" text,
	"done_on" date NOT NULL,
	"captured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "asana_done_site_idx" ON "asana_done" USING btree ("site","done_on");