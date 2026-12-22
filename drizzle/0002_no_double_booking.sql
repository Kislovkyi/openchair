-- Nobody can have two active appointments at the same time. Postgres enforces it, so two
-- clients racing for the same slot can never both win: the second insert fails with
-- SQLSTATE 23P01 (exclusion_violation) and the app offers other times instead.
-- Cancelled appointments and no-shows free the chair.
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    tstzrange("starts_at", "busy_until", '[)') WITH &&
  ) WHERE ("status" NOT IN ('cancelled', 'no_show'));
