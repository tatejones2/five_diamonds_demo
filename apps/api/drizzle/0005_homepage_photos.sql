CREATE TABLE "homepage_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" text NOT NULL,
	"widths" jsonb NOT NULL,
	"alt_text" text NOT NULL,
	"is_visible" boolean DEFAULT true NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"focus_x" integer DEFAULT 50 NOT NULL,
	"focus_y" integer DEFAULT 50 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"import_key" text,
	"uploaded_by" uuid,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "homepage_photos_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "homepage_photos_import_key_unique" UNIQUE("import_key"),
	CONSTRAINT "homepage_photos_focus_ck" CHECK ("homepage_photos"."focus_x" between 0 and 100 and "homepage_photos"."focus_y" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "homepage_photos" ADD CONSTRAINT "homepage_photos_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;