from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any
import os

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict

from .config import load_settings
from .database import ALLOWED_STORES, DatabaseAdapter
from .security import validate_origin, verify_bearer


settings = load_settings()
database = DatabaseAdapter(settings.database_url)


class ValueRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: Any


@asynccontextmanager
async def lifespan(_app: FastAPI):
    database.initialize()
    print(f"[AIH Agent] Database provider: {database.dialect}")
    print(f"[AIH Agent] Listening on {settings.host}:{settings.port}")
    yield
    database.close()


app = FastAPI(
    title="Anonymous Inspector Hub Local Agent",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


if settings.allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
        expose_headers=["X-Process-Time-ms"],
        max_age=600,
    )


@app.middleware("http")
async def origin_guard(request: Request, call_next):
    try:
        validate_origin(request, settings.allowed_origins)
    except HTTPException as exc:
        return Response(
            content='{"detail":"Request Origin is not allowed."}',
            status_code=exc.status_code,
            media_type="application/json",
        )
    import time
    started = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - started) * 1000
    response.headers["X-Process-Time-ms"] = f"{elapsed_ms:.2f}"
    if os.getenv("AIH_AGENT_DEBUG", "false").lower() in {"1", "true", "yes", "on"}:
        route = "/api/v1/stores/{store}/{key}" if request.url.path.startswith("/api/v1/stores/") else request.url.path
        print(f"[AIH Agent][DEBUG] {request.method} {route} -> {response.status_code} ({elapsed_ms:.2f} ms)")
    return response


def authorized(request: Request) -> None:
    verify_bearer(settings.token, request.headers.get("authorization"))


def require_store(store: str) -> str:
    if store not in ALLOWED_STORES:
        raise HTTPException(status_code=404, detail="Unknown data collection.")
    return store


@app.get("/api/v1/health")
def health(_: None = Depends(authorized)):
    return {"status": "ok", "service": "AIH Local Agent", "version": "1.0.0"}


@app.get("/api/v1/database/info")
def database_info(_: None = Depends(authorized)):
    return database.info()


@app.get("/api/v1/database/telemetry")
def database_telemetry(_: None = Depends(authorized)):
    return database.telemetry()


@app.post("/api/v1/database/telemetry/reset")
def reset_database_telemetry(_: None = Depends(authorized)):
    return {"reset": True, "telemetry": database.telemetry(reset=True)}


@app.get("/api/v1/stores/{store}")
def get_store(store: str, _: None = Depends(authorized)):
    require_store(store)
    return {"items": database.get_all(store)}


@app.get("/api/v1/stores/{store}/{key:path}")
def get_record(store: str, key: str, _: None = Depends(authorized)):
    require_store(store)
    try:
        value = database.get(store, key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if value is None:
        raise HTTPException(status_code=404, detail="Record not found.")
    return {"key": key, "value": value}


@app.put("/api/v1/stores/{store}/{key:path}", status_code=status.HTTP_200_OK)
def put_record(store: str, key: str, body: ValueRequest, _: None = Depends(authorized)):
    require_store(store)
    try:
        database.upsert(store, key, body.value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"key": key, "saved": True}


@app.delete("/api/v1/stores/{store}/{key:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_record(store: str, key: str, _: None = Depends(authorized)):
    require_store(store)
    try:
        database.delete(store, key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.websocket("/api/v1/ws")
async def websocket_storage(websocket):
    import asyncio
    import hmac
    from fastapi import WebSocket, WebSocketDisconnect
    from starlette.concurrency import run_in_threadpool

    # WebSocket handshakes do not use the HTTP middleware, so enforce the
    # same exact Origin allowlist here before accepting the connection.
    origin = websocket.headers.get("origin")
    if origin and settings.allowed_origins and origin not in settings.allowed_origins:
        await websocket.close(code=1008, reason="Origin is not allowed.")
        return

    await websocket.accept()
    try:
        auth = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        supplied = auth.get("token", "") if isinstance(auth, dict) and auth.get("type") == "auth" else ""
        if not isinstance(supplied, str) or not supplied or not hmac.compare_digest(supplied, settings.token):
            await websocket.send_json({"type": "auth", "success": False, "error": "Invalid Bearer token."})
            await websocket.close(code=1008, reason="Authentication failed.")
            return
        await websocket.send_json({"type": "auth", "success": True, "protocol": 1})

        send_lock = asyncio.Lock()
        tasks = set()

        async def send(payload):
            async with send_lock:
                await websocket.send_json(payload)

        async def execute(operation, payload):
            if operation == "health":
                return {"status": "ok", "service": "AIH Local Agent", "version": "1.0.0"}
            if operation == "database.info":
                return await run_in_threadpool(database.info)
            store = payload.get("store")
            if store not in ALLOWED_STORES:
                raise ValueError("Unknown data collection.")
            if operation == "store.get":
                key = payload.get("key")
                value = await run_in_threadpool(database.get, store, key)
                return {"found": value is not None, "value": value}
            if operation == "store.put":
                key = payload.get("key")
                await run_in_threadpool(database.upsert, store, key, payload.get("value"))
                return {"saved": True}
            if operation == "store.delete":
                key = payload.get("key")
                deleted = await run_in_threadpool(database.delete, store, key)
                return {"deleted": bool(deleted)}
            if operation == "store.getAll":
                items = await run_in_threadpool(database.get_all, store)
                return {"items": items}
            if operation == "store.clear":
                count = await run_in_threadpool(database.clear, store)
                return {"cleared": True, "count": count}
            raise ValueError("Unsupported WebSocket operation.")

        async def process(message):
            request_id = message.get("id")
            try:
                operation = message.get("operation")
                payload = message.get("payload") or {}
                if not isinstance(payload, dict):
                    raise ValueError("Request payload must be an object.")
                if message.get("type") == "batch" or operation == "batch":
                    operations = payload.get("operations")
                    if not isinstance(operations, list) or not operations or len(operations) > 100:
                        raise ValueError("Batch must contain 1–100 operations.")
                    results = []
                    for item in operations:
                        try:
                            if not isinstance(item, dict):
                                raise ValueError("Invalid batch operation.")
                            result = await execute(item.get("operation"), item.get("payload") or {})
                            results.append({"success": True, "payload": result})
                        except Exception as exc:
                            results.append({"success": False, "error": str(exc)[:300]})
                    result_payload = {"results": results}
                else:
                    result_payload = await execute(operation, payload)
                await send({"type": "response", "id": request_id, "success": True, "payload": result_payload})
            except Exception as exc:
                await send({"type": "response", "id": request_id, "success": False, "error": str(exc)[:500]})

        while True:
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                continue
            if message.get("type") == "ping":
                await send({"type": "pong", "id": message.get("id")})
                continue
            if message.get("type") not in {"request", "batch"} or not isinstance(message.get("id"), str):
                continue
            task = asyncio.create_task(process(message))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
    except asyncio.TimeoutError:
        try:
            await websocket.close(code=1008, reason="Authentication timeout.")
        except Exception:
            pass
    except WebSocketDisconnect:
        pass
    finally:
        for task in tuple(locals().get("tasks", ())):
            task.cancel()
        if locals().get("tasks"):
            await asyncio.gather(*tasks, return_exceptions=True)


@app.delete("/api/v1/stores/{store}", status_code=status.HTTP_204_NO_CONTENT)
def clear_store(store: str, _: None = Depends(authorized)):
    require_store(store)
    database.clear(store)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
