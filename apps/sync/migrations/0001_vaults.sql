-- One row per Pro key: its settings, encrypted on the writer's device with a key the server never sees.
-- id: derived from the Pro key (hex), never the key itself.
-- auth: SHA-256 of the write token, also derived from the key; the first write sets it.
-- version: goes up by one on every write, so two devices can't overwrite each other.
CREATE TABLE vaults (
  id TEXT PRIMARY KEY,
  auth TEXT NOT NULL,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
