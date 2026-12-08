# Anonymous Inspector Hub WebAPI Contract

The WebAPI is the operational-data boundary between AIH and any database host: Local Agent, LAN service, or remote Cloud deployment. Base settings and AssetManager cache always remain in GM.

Every request requires `Authorization: Bearer <token>`. Reject missing/invalid tokens, never log tokens, and validate request origins for local deployments.

Base URL example: `http://127.0.0.1:8787/api/v1`.

- `GET /health` — service health.
- `GET /database/info` — active database provider and schema version.
- `GET /stores/{store}` — `{ "items": [{ "key": "record-key", "value": {} }] }`.
- `GET /stores/{store}/{key}` — `{ "key": "record-key", "value": {} }`; 404 when absent.
- `PUT /stores/{store}/{key}` — accepts `{ "value": {} }` and upserts.
- `DELETE /stores/{store}/{key}` — delete one record.
- `DELETE /stores/{store}` — clear a collection.

Collections: `websites`, `results`, `metadata`, `executions`, `sites`, `resources`, `scans`, `findings`, `moduleData`.

The Agent owns SQL, schema/migrations, parameter binding, transactions and connection management. SQLite, MySQL and SQL Server must implement the same contract. One database per Agent instance initially; no synchronization or replication.
