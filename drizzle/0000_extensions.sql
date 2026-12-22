-- btree_gist lets one exclusion constraint combine "same person" (=) with
-- "overlapping time" (&&). See 0002_no_double_booking.sql.
CREATE EXTENSION IF NOT EXISTS btree_gist;
