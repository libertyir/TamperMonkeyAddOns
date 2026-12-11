from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    Column, DateTime, Index, Integer, JSON, MetaData, String, Table, Text,
    create_engine, delete, event, func, insert, select, update
)
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import IntegrityError


SCHEMA_VERSION = 2
ALLOWED_STORES = frozenset({
    "websites", "results", "metadata", "executions",
    "sites", "resources", "scans", "findings", "moduleData",
    "sensitiveData", "sensitiveDataSources",
})

# Fields promoted to real SQL columns. Remaining module-specific attributes
# are kept in a JSON column, not used as record identity or indexed keys.
FIELDS: dict[str, dict[str, Any]] = {
    "websites": {
        "guid": String(64), "domain": String(255), "hostname": String(255),
        "origin": String(512), "title": String(512), "protocol": String(16),
        "firstSeen": DateTime(timezone=True), "lastSeen": DateTime(timezone=True),
    },
    "results": {
        "resultGuid": String(64), "websiteGuid": String(64),
        "moduleId": String(160), "status": String(40),
        "createdAt": DateTime(timezone=True), "completedAt": DateTime(timezone=True),
    },
    "executions": {
        "guid": String(64), "websiteGuid": String(64), "moduleId": String(160),
        "status": String(40), "startedAt": DateTime(timezone=True),
        "completedAt": DateTime(timezone=True),
    },
    "sites": {
        "guid": String(64), "domain": String(255), "hostname": String(255),
        "origin": String(512), "protocol": String(16),
    },
    "resources": {
        "url": Text(), "websiteGuid": String(64), "siteGuid": String(64),
        "type": String(80), "status": String(40), "contentType": String(160),
        "size": Integer(),
    },
    "scans": {
        "guid": String(64), "websiteGuid": String(64), "siteGuid": String(64),
        "moduleId": String(160), "status": String(40),
        "startedAt": DateTime(timezone=True), "completedAt": DateTime(timezone=True),
    },
    "findings": {
        "guid": String(64), "websiteGuid": String(64), "siteGuid": String(64),
        "scanGuid": String(64), "resourceUrl": Text(), "moduleId": String(160),
        "severity": String(32), "type": String(160), "status": String(40),
    },
    "moduleData": {
        "moduleId": String(160), "websiteGuid": String(64),
        "siteGuid": String(64), "dataKey": Text(),
    },
    "sensitiveData": {"Id": String(64), "Key": String(100), "Value": Text()},
    "sensitiveDataSources": {
        "Id": String(64), "SensitiveDataId": String(64), "Site": String(255),
        "Url": Text(), "SourceType": String(80), "DetectorId": String(160),
        "FoundAt": DateTime(timezone=True),
    },
    "metadata": {},
}


class DatabaseError(RuntimeError):
    pass


def _resolve_sqlserver_driver(database_url: str) -> str:
    url = make_url(database_url)
    query = dict(url.query)
    if query.get("odbc_connect") or query.get("dsn"):
        return database_url
    requested = query.get("driver")
    try:
        import pyodbc
        installed = pyodbc.drivers()
    except ImportError as exc:
        raise DatabaseError(
            "SQL Server was selected, but pyodbc is missing. Install "
            "requirements-sqlserver.txt."
        ) from exc
    by_name = {name.casefold(): name for name in installed}
    if requested:
        if str(requested).casefold() not in by_name:
            raise DatabaseError(f"SQL Server ODBC driver '{requested}' is not installed.")
        return database_url
    preferred = (
        "ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server",
        "SQL Server", "SQL Server Native Client 11.0",
    )
    selected = next((by_name[n.casefold()] for n in preferred if n.casefold() in by_name), None)
    if selected is None:
        selected = next((n for n in installed if "sql server" in n.casefold()), None)
    if selected is None:
        raise DatabaseError("No SQL Server ODBC driver is installed.")
    query["driver"] = selected
    print(f"[AIH Agent] SQL Server ODBC driver selected: {selected}")
    return url.set(query=query).render_as_string(hide_password=False)


class DatabaseAdapter:
    """Structured SQL collections behind the unchanged WebAPI storage contract."""

    def __init__(self, database_url: str) -> None:
        if not database_url:
            raise ValueError("AIH_DATABASE_URL is required.")
        try:
            dialect = make_url(database_url).get_backend_name()
        except Exception as exc:
            raise ValueError("Invalid AIH_DATABASE_URL.") from exc
        if dialect not in {"sqlite", "mysql", "mssql"}:
            raise ValueError("Supported database providers are SQLite, MySQL and SQL Server.")
        if dialect == "mssql":
            database_url = _resolve_sqlserver_driver(database_url)
        connect_args = {"check_same_thread": False, "timeout": 30} if dialect == "sqlite" else {}
        self.engine: Engine = create_engine(
            database_url, future=True, pool_pre_ping=True, connect_args=connect_args
        )
        self.dialect = dialect
        self._telemetry_lock = threading.Lock()
        self._sql_counts = {"total": 0, "select": 0, "insert": 0, "update": 0, "delete": 0, "other": 0}
        self._sql_total_ms = 0.0
        self._sql_max_ms = 0.0
        self._sql_samples = deque(maxlen=5000)
        self._pool_counts = {"connect": 0, "checkout": 0, "checkin": 0, "checkedOut": 0}
        self._install_telemetry()
        self.metadata = MetaData()
        self.tables: dict[str, Table] = {}
        for store in sorted(ALLOWED_STORES):
            columns = [
                Column("key_hash", String(64), primary_key=True),
                Column("record_key", Text(), nullable=False),
            ]
            if store == "metadata":
                columns.append(Column("value", JSON, nullable=False))
            else:
                for name, kind in FIELDS[store].items():
                    columns.append(Column(name, kind, nullable=True))
                columns.append(Column("attributes", JSON, nullable=False))
            columns.append(Column("updated_at", DateTime(timezone=True), nullable=False))
            table = Table(f"aih_{store}", self.metadata, *columns)
            self.tables[store] = table
            for indexed in ("moduleId", "websiteGuid", "siteGuid", "status", "domain", "hostname", "Key", "SensitiveDataId", "Site", "SourceType"):
                if indexed in table.c:
                    Index(f"ix_aih_{store}_{indexed}", table.c[indexed])

        self.schema = Table(
            "aih_schema", self.metadata,
            Column("id", Integer, primary_key=True),
            Column("version", Integer, nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
        )

        if dialect == "sqlite":
            from sqlalchemy import event

            @event.listens_for(self.engine, "connect")
            def _sqlite_pragmas(connection: Any, _record: Any) -> None:
                cursor = connection.cursor()
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA synchronous=NORMAL")
                cursor.execute("PRAGMA busy_timeout=30000")
                cursor.close()

    def _install_telemetry(self) -> None:
        @event.listens_for(self.engine, "before_cursor_execute")
        def _before_cursor_execute(_conn: Any, _cursor: Any, _statement: str, _parameters: Any, context: Any, _many: bool) -> None:
            context._aih_started_at = time.perf_counter()
        @event.listens_for(self.engine, "after_cursor_execute")
        def _after_cursor_execute(_conn: Any, _cursor: Any, statement: str, _parameters: Any, context: Any, _many: bool) -> None:
            started = getattr(context, "_aih_started_at", None)
            if started is None: return
            elapsed = max(0.0, (time.perf_counter() - started) * 1000)
            match = re.match(r"\s*(SELECT|INSERT|UPDATE|DELETE)\b", statement, re.I)
            kind = match.group(1).lower() if match else "other"
            with self._telemetry_lock:
                self._sql_counts["total"] += 1; self._sql_counts[kind] += 1
                self._sql_total_ms += elapsed; self._sql_max_ms = max(self._sql_max_ms, elapsed); self._sql_samples.append(elapsed)
        @event.listens_for(self.engine.pool, "connect")
        def _pool_connect(_dbapi_connection: Any, _record: Any) -> None:
            with self._telemetry_lock: self._pool_counts["connect"] += 1
        @event.listens_for(self.engine.pool, "checkout")
        def _pool_checkout(_dbapi_connection: Any, _record: Any, _proxy: Any) -> None:
            with self._telemetry_lock: self._pool_counts["checkout"] += 1; self._pool_counts["checkedOut"] += 1
        @event.listens_for(self.engine.pool, "checkin")
        def _pool_checkin(_dbapi_connection: Any, _record: Any) -> None:
            with self._telemetry_lock: self._pool_counts["checkin"] += 1; self._pool_counts["checkedOut"] = max(0,self._pool_counts["checkedOut"]-1)
    def telemetry(self, reset: bool = False) -> dict[str, Any]:
        with self._telemetry_lock:
            samples=sorted(self._sql_samples); counts=dict(self._sql_counts); total_ms=self._sql_total_ms; max_ms=self._sql_max_ms; pool_counts=dict(self._pool_counts)
            if reset:
                self._sql_counts={"total":0,"select":0,"insert":0,"update":0,"delete":0,"other":0}; self._sql_total_ms=0.0; self._sql_max_ms=0.0; self._sql_samples.clear()
                self._pool_counts={"connect":0,"checkout":0,"checkin":0,"checkedOut":pool_counts["checkedOut"]}
        def pct(p: float) -> float:
            return round(samples[min(len(samples)-1,max(0,int(len(samples)*p+0.999999)-1))],3) if samples else 0.0
        pool=self.engine.pool
        try: pool_status=pool.status()
        except Exception: pool_status=None
        try: pool_size=pool.size()
        except Exception: pool_size=None
        try: checked_out=pool.checkedout()
        except Exception: checked_out=pool_counts["checkedOut"]
        try: overflow=pool.overflow()
        except Exception: overflow=None
        return {"sql":{"count":counts["total"],"byType":{k:v for k,v in counts.items() if k!="total"},"totalMs":round(total_ms,3),"avgMs":round(total_ms/counts["total"],3) if counts["total"] else 0.0,"maxMs":round(max_ms,3),"p50Ms":pct(.5),"p95Ms":pct(.95),"sampleCount":len(samples)},"pool":{**pool_counts,"size":pool_size,"checkedOutNow":checked_out,"overflow":overflow,"status":pool_status,"waitTimeMeasured":False}}
    def initialize(self) -> None:
        # Legacy data is explicitly disposable in this development stage.
        # Remove the old flat table once, then create the versioned schema.
        from sqlalchemy import inspect
        inspector = inspect(self.engine)
        if "aih_records" in inspector.get_table_names():
            legacy = Table(
                "aih_records", MetaData(), autoload_with=self.engine
            )
            legacy.drop(self.engine)
            print("[AIH Agent] Removed legacy flat table aih_records.")
        self.metadata.create_all(self.engine)
        with self.engine.begin() as connection:
            current = connection.execute(select(self.schema.c.version).where(self.schema.c.id == 1)).scalar_one_or_none()
            if current is None:
                connection.execute(insert(self.schema).values(
                    id=1, version=SCHEMA_VERSION, updated_at=datetime.now(timezone.utc)
                ))
            elif current != SCHEMA_VERSION:
                raise DatabaseError(
                    f"Database schema version {current} is incompatible with {SCHEMA_VERSION}. "
                    "Remove the experimental AIH tables and restart the Agent."
                )

    @staticmethod
    def validate_store(store: str) -> str:
        if store not in ALLOWED_STORES:
            raise ValueError(f"Unknown data collection: {store}")
        return store

    @staticmethod
    def validate_key(key: str) -> str:
        if not isinstance(key, str) or not key or "\x00" in key:
            raise ValueError("Record key must be a non-empty string without NUL characters.")
        return key

    @staticmethod
    def _hash(key: str) -> str:
        return hashlib.sha256(key.encode("utf-8")).hexdigest()

    @staticmethod
    def _json_value(value: Any) -> Any:
        try:
            encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            return json.loads(encoded)
        except (TypeError, ValueError) as exc:
            raise ValueError("Record value must be valid JSON data.") from exc

    def _columns(self, store: str, value: Any) -> dict[str, Any]:
        if not isinstance(value, dict):
            return {"attributes": {"value": value}}
        promoted = FIELDS[store]
        known: dict[str, Any] = {}
        consumed: set[str] = set()
        for name, kind in promoted.items():
            item = value.get(name)
            if item is None:
                continue
            if isinstance(kind, DateTime) and isinstance(item, str):
                try:
                    item = datetime.fromisoformat(item.replace("Z", "+00:00"))
                except ValueError:
                    continue
            if isinstance(kind, Integer):
                try:
                    item = int(item)
                except (TypeError, ValueError):
                    continue
            elif not isinstance(kind, Text) and not isinstance(item, (str, int, float, bool)):
                continue
            known[name] = item
            consumed.add(name)
        known["attributes"] = {k: v for k, v in value.items() if k not in consumed}
        return known

    def _value(self, store: str, row: Any) -> Any:
        if store == "metadata":
            return row.value
        result = dict(row.attributes or {})
        for name in FIELDS[store]:
            value = getattr(row, name)
            if value is not None:
                result[name] = value.isoformat() if isinstance(value, datetime) else value
        return result

    def get(self, store: str, key: str) -> Any | None:
        self.validate_store(store)
        key = self.validate_key(key)
        table = self.tables[store]
        with self.engine.connect() as connection:
            row = connection.execute(select(table).where(table.c.key_hash == self._hash(key))).mappings().first()
        if row is None or row["record_key"] != key:
            return None
        if store == "metadata":
            return row["value"]
        value = dict(row["attributes"] or {})
        for name in FIELDS[store]:
            item = row[name]
            if item is not None:
                value[name] = item.isoformat() if isinstance(item, datetime) else item
        return value

    def put(self, store: str, key: str, value: Any) -> None:
        self.validate_store(store)
        key = self.validate_key(key)
        table = self.tables[store]
        values = {
            "record_key": key,
            "updated_at": datetime.now(timezone.utc),
        }
        if store == "metadata":
            values["value"] = self._json_value(value)
        else:
            values.update(self._columns(store, self._json_value(value)))
        values["key_hash"] = self._hash(key)
        with self.engine.begin() as connection:
            result = connection.execute(
                update(table).where(table.c.key_hash == values["key_hash"]).values(**{
                    k: v for k, v in values.items() if k != "key_hash"
                })
            )
            if not result.rowcount:
                try:
                    connection.execute(insert(table).values(**values))
                except IntegrityError:
                    connection.execute(
                        update(table).where(table.c.key_hash == values["key_hash"]).values(**{
                            k: v for k, v in values.items() if k != "key_hash"
                        })
                    )

    def upsert(self, store: str, key: str, value: Any) -> None:
        self.put(store, key, value)

    def get_all(self, store: str) -> list[dict[str, Any]]:
        self.validate_store(store)
        table = self.tables[store]
        with self.engine.connect() as connection:
            rows = connection.execute(select(table).order_by(table.c.record_key)).mappings().all()
        return [
            {"key": row["record_key"], "value": row["value"] if store == "metadata" else self._value(store, row)}
            for row in rows
        ]

    def delete(self, store: str, key: str) -> bool:
        self.validate_store(store)
        key = self.validate_key(key)
        table = self.tables[store]
        with self.engine.begin() as connection:
            result = connection.execute(delete(table).where(
                table.c.key_hash == self._hash(key), table.c.record_key == key
            ))
        return bool(result.rowcount)

    def clear(self, store: str) -> int:
        self.validate_store(store)
        with self.engine.begin() as connection:
            result = connection.execute(delete(self.tables[store]))
        return int(result.rowcount or 0)

    def info(self) -> dict[str, Any]:
        counts: dict[str, int] = {}
        with self.engine.connect() as connection:
            for store, table in self.tables.items():
                counts[store] = int(
                    connection.execute(select(func.count()).select_from(table)).scalar_one()
                )
        return {
            "provider": self.dialect,
            "schemaVersion": SCHEMA_VERSION,
            "tables": {store: f"aih_{store}" for store in sorted(self.tables)},
            "recordCounts": counts,
        }

    def close(self) -> None:
        self.engine.dispose()
