-- Existing comments were public. Populate the new column without UPDATEs:
-- historical reviews may predate ClientAttendance and must not be revalidated.
DO $migration$
BEGIN
ALTER TABLE "Review" ADD COLUMN "publicarComentario" BOOLEAN NOT NULL DEFAULT true;
-- New evaluations require explicit permission to publish their comment.
ALTER TABLE "Review" ALTER COLUMN "publicarComentario" SET DEFAULT false;

-- An empty string represents an evaluation without an optional comment.
ALTER TABLE "Review" DROP CONSTRAINT "Review_comentario_check";
ALTER TABLE "Review" ADD CONSTRAINT "Review_comentario_check"
  CHECK (char_length(trim("comentario")) BETWEEN 0 AND 500);
END;
$migration$;
