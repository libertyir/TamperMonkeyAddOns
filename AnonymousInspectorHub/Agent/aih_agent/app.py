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


@app.delete("/api/v1/stores/{store}", status_code=status.HTTP_204_NO_CONTENT)
def clear_store(store: str, _: None = Depends(authorized)):
    require_store(store)
    database.clear(store)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
