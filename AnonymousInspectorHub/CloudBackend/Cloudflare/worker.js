/* Cloudflare Worker + D1 example for AIH one-way event ingestion.
   Bind a D1 database as DB. Set optional AIH_BEARER_TOKEN secret.
   Run schema.sql once before deploying. */
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS" }
});
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS" } });
    const url = new URL(request.url);
    if (env.AIH_BEARER_TOKEN) {
      const supplied = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (supplied !== env.AIH_BEARER_TOKEN) return json({ success: false, message: "Unauthorized" }, 401);
    }
    if (url.pathname.endsWith("/health") && request.method === "GET") return json({ success: true, service: "AIH ingest", version: 1 });
    if (!url.pathname.endsWith("/ingest") || request.method !== "POST") return json({ success: false, message: "Not found" }, 404);
    let body;
    try { body = await request.json(); } catch { return json({ success: false, message: "Invalid JSON" }, 400); }
    if (!body || typeof body.clientId !== "string" || !Array.isArray(body.records) || body.records.length > 100)
      return json({ success: false, message: "Invalid batch" }, 400);
    const acknowledged = [];
    for (const item of body.records) {
      if (!item || typeof item.eventId !== "string" || item.clientId !== body.clientId ||
          !["websites", "results", "executions"].includes(item.store) ||
          !["upsert", "delete"].includes(item.operation) || typeof item.recordId !== "string")
        continue;
      const payload = JSON.stringify(item.operation === "upsert" ? item.data : null);
      await env.DB.prepare("INSERT OR IGNORE INTO aih_events(event_id,client_id,store_name,record_id,operation,payload,created_at) VALUES(?,?,?,?,?,?,?)")
        .bind(item.eventId, body.clientId, item.store, item.recordId, item.operation, payload, item.createdAt || new Date().toISOString()).run();
      acknowledged.push(item.eventId);
    }
    return json({ success: true, acknowledged });
  }
};
