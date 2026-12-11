using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
var token = Environment.GetEnvironmentVariable("AIH_BEARER_TOKEN") ?? "";
app.Use(async (context, next) => {
    context.Response.Headers.AccessControlAllowOrigin = "*";
    context.Response.Headers.AccessControlAllowHeaders = "Authorization,Content-Type";
    context.Response.Headers.AccessControlAllowMethods = "GET,POST,OPTIONS";
    if (context.Request.Method == "OPTIONS") { context.Response.StatusCode = 204; return; }
    if (token.Length > 0) {
        var supplied = context.Request.Headers.Authorization.ToString();
        var expected = "Bearer " + token;
        var left = System.Text.Encoding.UTF8.GetBytes(supplied);
        var right = System.Text.Encoding.UTF8.GetBytes(expected);
        if (left.Length != right.Length || !CryptographicOperations.FixedTimeEquals(left, right)) {
            context.Response.StatusCode = 401;
            await context.Response.WriteAsJsonAsync(new { success=false, message="Unauthorized" });
            return;
        }
    }
    await next();
});
app.MapGet("/api/v1/health", () => Results.Json(new { success=true, service="AIH ingest", version=1 }));
app.MapPost("/api/v1/ingest", async ([FromBody] JsonElement body, HttpContext context) => {
    if (!body.TryGetProperty("clientId", out var client) || client.ValueKind != JsonValueKind.String ||
        !body.TryGetProperty("records", out var records) || records.ValueKind != JsonValueKind.Array ||
        records.GetArrayLength() > 100)
        return Results.BadRequest(new { success=false, message="Invalid batch" });

    // Connect this endpoint to your chosen repository (SQL Server, MySQL, PostgreSQL, MongoDB, etc.).
    // Do not return an acknowledgement until the event is durably inserted with eventId uniqueness.
    // The safe default is 501: this template will not falsely acknowledge unpersisted data.
    await Task.CompletedTask;
    return Results.Json(new {
        success=false,
        message="Persistence is not configured. Implement durable idempotent event insertion before enabling sync."
    }, statusCode: 501);
});
app.Run();
