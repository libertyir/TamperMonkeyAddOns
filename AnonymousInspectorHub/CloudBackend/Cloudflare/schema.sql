CREATE TABLE IF NOT EXISTS aih_events (
  event_id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  store_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
  payload TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aih_events_client_created
  ON aih_events(client_id, created_at);
CREATE INDEX IF NOT EXISTS idx_aih_events_store_record
  ON aih_events(store_name, record_id);
