-- Nullable columns preserve existing workplaces and their relationships.
ALTER TABLE "LugarTrabajo"
  ADD COLUMN "latitud" DOUBLE PRECISION,
  ADD COLUMN "longitud" DOUBLE PRECISION;

ALTER TABLE "LugarTrabajo" ADD CONSTRAINT "LugarTrabajo_coordinates_check" CHECK (
  ("latitud" IS NULL AND "longitud" IS NULL) OR
  ("latitud" IS NOT NULL AND "longitud" IS NOT NULL
    AND "latitud" BETWEEN -90 AND 90 AND "longitud" BETWEEN -180 AND 180)
);
