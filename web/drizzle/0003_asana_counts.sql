CREATE TABLE "asana_counts" (
	"tracker" text NOT NULL,
	"stage" text NOT NULL,
	"date" date NOT NULL,
	"count" double precision NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	CONSTRAINT "asana_counts_tracker_stage_date_pk" PRIMARY KEY("tracker","stage","date")
);
--> statement-breakpoint
CREATE INDEX "asana_date_idx" ON "asana_counts" USING btree ("date");