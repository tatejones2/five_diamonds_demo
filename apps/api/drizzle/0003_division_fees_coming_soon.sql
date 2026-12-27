ALTER TYPE "public"."tournament_status" ADD VALUE 'coming_soon' BEFORE 'published_open';--> statement-breakpoint
ALTER TABLE "divisions" ALTER COLUMN "capacity" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "divisions" ADD COLUMN "entry_fee_cents" integer;--> statement-breakpoint
ALTER TABLE "divisions" ADD CONSTRAINT "divisions_entry_fee_ck" CHECK ("divisions"."entry_fee_cents" >= 0);