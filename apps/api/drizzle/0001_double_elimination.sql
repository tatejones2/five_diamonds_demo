DROP INDEX "bracket_edges_from_unique";--> statement-breakpoint
ALTER TABLE "bracket_advancement_edges" ADD COLUMN "outcome" text DEFAULT 'winner' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "bracket_edges_from_unique" ON "bracket_advancement_edges" USING btree ("from_matchup_id","outcome");