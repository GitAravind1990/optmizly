-- Key takeaways shown in a box under each post's H1. Empty means no box.
-- A column on an existing table, which already has RLS (migration 0003), so nothing to enable.
ALTER TABLE "BlogPost" ADD COLUMN "takeaways" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
