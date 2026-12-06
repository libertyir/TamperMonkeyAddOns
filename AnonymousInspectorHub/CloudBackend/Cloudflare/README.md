# Cloudflare Worker Setup (D1 or MongoDB)

This guide deploys the AIH one-way ingestion API on Cloudflare Workers. Choose **D1** (Cloudflare's native SQL database) or **MongoDB Atlas**. Both implement the same AIH contract, so no client-side database driver or AIH code change is needed.

- AIH API base URL: `https://<worker-name>.<account-subdomain>.workers.dev/api/v1`
- Health check: `GET /health`
- Ingest: `POST /ingest`
- The Worker stores events only. It does not expose a download/read-back endpoint to AIH.

> **Recommendation:** Start with D1. It is the simplest Cloudflare-native option and does not require opening a database to public network connections. Choose MongoDB when you already use MongoDB or need its document database ecosystem.

## 1. Create the Cloudflare Worker

You can create a Worker from the Cloudflare dashboard or deploy from a local folder using Wrangler.

### Dashboard route

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Open **Workers & Pages**.
3. Select **Create** → **Worker** and deploy a starter Worker.
4. Open the Worker and use **Edit code** to replace the starter code with the appropriate example from this folder:
   - D1: `worker.js`
   - MongoDB: use the MongoDB Worker code in the section below.
5. Save and deploy. The final Worker URL is shown on its overview page.

For MongoDB, Wrangler is the recommended deployment route because the Worker needs the official `mongodb` npm package.

### Wrangler route

Install Node.js (LTS) and npm, then create a Worker project:

```bash
npm create cloudflare@latest -- aih-cloud-sync
cd aih-cloud-sync
```

Choose a Worker project. Copy the relevant Worker implementation into the project's entry file and follow the matching database section below. Deploy with:

```bash
npx wrangler deploy
```

## 2. Option A — Cloudflare D1 (native SQL database)

D1 is the easiest option when you want the database and API to live entirely in Cloudflare.

### Create the database

**From the dashboard:**

1. Open **Storage & Databases** → **D1 SQL Database**.
2. Select **Create** and name it, for example, `aih-sync-db`.
3. Open the database's **Console** and execute the contents of `schema.sql`.

**Or using Wrangler:**

```bash
npx wrangler d1 create aih-sync-db
```

Copy the returned `database_id`. Add this binding to `wrangler.toml` in your Worker project:

```toml
name = "aih-cloud-sync"
main = "worker.js"
compatibility_date = "2025-03-20"

[[d1_databases]]
binding = "DB"
database_name = "aih-sync-db"
database_id = "PASTE_DATABASE_ID_HERE"
```

Copy `schema.sql` from this folder into the Worker project, then create the tables in the remote D1 database:

```bash
npx wrangler d1 execute aih-sync-db --remote --file=./schema.sql
```

The binding name must be exactly `DB`, because `worker.js` accesses `env.DB`.

### Add the Worker code and deploy

Use `CloudBackend/Cloudflare/worker.js` as the Worker entry point. If you created the Worker in the dashboard, add a D1 binding in **Worker → Settings → Bindings → Add → D1 database**:

- Variable name: `DB`
- D1 database: `aih-sync-db`

Save and deploy the Worker.

## 3. Option B — MongoDB Atlas

Cloudflare Workers can connect to MongoDB using the official MongoDB Node.js driver over TCP/TLS. This is a native driver connection, **not** the old Atlas Data API (which has reached end-of-life).

### Create a MongoDB database

1. Sign in to [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Create a project and a cluster. The Atlas free/shared option may be available depending on your account and region.
3. Under **Database Access**, create a database user with a strong password. Give it only the database permissions required for the AIH database.
4. Under **Network Access**, configure access for Cloudflare Workers. Workers' outbound TCP connections do not originate from a single personal/static IP by default. For a basic direct connection, Atlas may require an IP access entry of `0.0.0.0/0` (allow from anywhere). This is a meaningful security trade-off: use a dedicated database user with a strong password and minimal privileges, keep the URI only in Worker Secrets, and do not reuse an administrator account. If you cannot accept a public IP allow-list entry, use a private networking/egress design supported by your Cloudflare and MongoDB plans instead.
5. In **Connect** → **Drivers**, choose Node.js and copy the connection string. Replace the password placeholder and URL-encode special characters in the username/password if necessary.

### Create a MongoDB Worker project

If you have not created a Worker project yet:

```bash
npm create cloudflare@latest -- aih-cloud-sync-mongodb
cd aih-cloud-sync-mongodb
npm install mongodb
```

Use a Worker compatibility date of `2025-03-20` or later and enable Node.js compatibility. For example, in `wrangler.toml`:

```toml
name = "aih-cloud-sync-mongodb"
main = "src/index.js"
compatibility_date = "2025-03-20"
compatibility_flags = ["nodejs_compat"]

[vars]
MONGODB_DATABASE = "aih"
```

### Add MongoDB secrets

Do not put the MongoDB URI or AIH token in source code or `wrangler.toml`.

```bash
npx wrangler secret put MONGODB_URI
npx wrangler secret put AIH_BEARER_TOKEN
```

Paste the Atlas connection string when prompted. The second secret is optional; if you do not want bearer-token authentication, omit it. If you enable it, enter the same token in AIH Cloud Sync settings.

### MongoDB Worker implementation

Replace `src/index.js` with the following code:

```javascript
import { MongoClient } from "mongodb";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization,content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS"
  }
});

const allowedStores = new Set(["websites", "results", "executions"]);
const allowedOperations = new Set(["upsert", "delete"]);

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization,content-type",
          "access-control-allow-methods": "GET,POST,OPTIONS"
        }
      });
    }

    const url = new URL(request.url);
    if (env.AIH_BEARER_TOKEN) {
      const supplied = (request.headers.get("authorization") || "").replace(/^Bearer\\s+/i, "");
      if (supplied !== env.AIH_BEARER_TOKEN) {
        return json({ success: false, message: "Unauthorized" }, 401);
      }
    }

    if (request.method === "GET" && url.pathname.endsWith("/health")) {
      return json({ success: true, service: "AIH ingest", database: "MongoDB", version: 1 });
    }
    if (request.method !== "POST" || !url.pathname.endsWith("/ingest")) {
      return json({ success: false, message: "Not found" }, 404);
    }

    let body;
    try {
      if (Number(request.headers.get("content-length") || 0) > 2_000_000) {
        return json({ success: false, message: "Payload too large" }, 413);
      }
      body = await request.json();
    } catch {
      return json({ success: false, message: "Invalid JSON" }, 400);
    }

    if (!body || typeof body.clientId !== "string" ||
        !Array.isArray(body.records) || body.records.length > 100) {
      return json({ success: false, message: "Invalid batch" }, 400);
    }

    const client = new MongoClient(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000
    });

    try {
      await client.connect();
      const db = client.db(env.MONGODB_DATABASE || "aih");
      const collection = db.collection("aih_events");
      await collection.createIndex({ eventId: 1 }, { unique: true });
      await collection.createIndex({ clientId: 1, createdAt: 1 });

      const acknowledged = [];
      for (const item of body.records) {
        if (!item || typeof item.eventId !== "string" ||
            item.clientId !== body.clientId ||
            typeof item.recordId !== "string" ||
            !allowedStores.has(item.store) ||
            !allowedOperations.has(item.operation)) {
          continue;
        }

        const document = {
          eventId: item.eventId,
          clientId: body.clientId,
          store: item.store,
          recordId: item.recordId,
          operation: item.operation,
          data: item.operation === "upsert" ? (item.data ?? null) : null,
          createdAt: item.createdAt || new Date().toISOString()
        };

        try {
          await collection.insertOne(document);
          acknowledged.push(item.eventId);
        } catch (error) {
          // A duplicate eventId means a previous retry already persisted it.
          if (error && error.code === 11000) {
            acknowledged.push(item.eventId);
          } else {
            // Do not acknowledge an event that was not durably stored.
            console.error("AIH event insert failed:", error);
          }
        }
      }

      return json({ success: true, acknowledged });
    } catch (error) {
      console.error("AIH MongoDB connection/ingest failed:", error);
      return json({ success: false, message: "Database connection or ingestion failed" }, 503);
    } finally {
      await client.close().catch(() => {});
    }
  }
};
```

Deploy:

```bash
npx wrangler deploy
```

**Connection note:** The direct Worker example opens and closes a MongoDB connection for each request. Cloudflare documents this as suitable for low-traffic use cases, with additional connection latency. For a busier deployment, follow Cloudflare's Durable Object MongoDB connection pattern to keep a connection alive between requests.

## 4. Connect AIH to the deployed Worker

After deployment, copy the Worker URL from Cloudflare. In AIH:

1. Open **Settings → Cloud Sync**.
2. Enable Sync.
3. Set **Server Base URL** to the Worker URL plus `/api/v1`, for example:
   `https://aih-cloud-sync.<your-subdomain>.workers.dev/api/v1`
4. If you configured `AIH_BEARER_TOKEN`, enter the same value in **Bearer Token**.
5. Save Settings → **Test Connection** → **Sync Now**.

The endpoint must expose both `GET /health` and `POST /ingest`. Do not add `/health` or `/ingest` to the Base URL itself.

## 5. Verify stored data

- **D1:** Open the D1 database → Console and run:
  `SELECT client_id, store_name, operation, COUNT(*) FROM aih_events GROUP BY client_id, store_name, operation;`
- **MongoDB:** Open Atlas → Browse Collections → database `aih` (or your configured `MONGODB_DATABASE`) → collection `aih_events`.

Each event is stored with its `clientId`, store, record ID, operation, timestamp and (for upserts) payload. The unique `eventId` makes retries idempotent. Delete operations are retained as events; they are not physical deletion commands.

## 6. Important behavior and security

- GM Storage remains AIH's primary/local storage. Cloudflare is a backup destination, not a replacement.
- Sync is one-way: browser → Worker → database. AIH does not download records from the server.
- Each browser installation has its own client ID. Multiple clients can send to the same database without replacing one another's events.
- Settings, module preferences, credentials, temporary cache and the sync queue are not uploaded.
- The Worker acknowledges only events that were stored (or were already stored with the same event ID). Unacknowledged items remain in the local queue.
- Use HTTPS. Keep database credentials and bearer tokens in Worker Secrets, not in source files.
- The examples use permissive CORS for ease of setup. If you operate a fixed set of origins, replace `*` with the required origin(s).

## Official references

- [Cloudflare D1 documentation](https://developers.cloudflare.com/d1/)
- [Cloudflare Workers: connect to MongoDB Atlas](https://developers.cloudflare.com/workers/tutorials/connect-to-mongodb-atlas/)
- [Cloudflare Workers MongoDB integration notes](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/)
- [MongoDB Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/)
- [MongoDB Atlas Data API deprecation notice](https://www.mongodb.com/docs/data-api-deprecation/)
