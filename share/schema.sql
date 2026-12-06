-- The link maker's links: see src/worker.ts.
CREATE TABLE IF NOT EXISTS cards (
  -- Twelve letters and figures from a hash of the rest: see linkId.
  id TEXT PRIMARY KEY,
  -- The design, as the site's address has it after the #.
  design TEXT NOT NULL,
  -- What a preview of the link says: the jumper's name, and a line about it.
  title TEXT NOT NULL,
  about TEXT NOT NULL,
  -- The card, a 1200 by 630 JPEG.
  card BLOB NOT NULL,
  -- When it was made, in milliseconds since 1970.
  made INTEGER NOT NULL
);
