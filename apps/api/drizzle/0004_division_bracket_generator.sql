ALTER TABLE "brackets" ADD COLUMN "replaced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "divisions" ADD COLUMN "generator_settings" jsonb;