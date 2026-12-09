from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Column, DateTime, MetaData, String, Table, Text, UniqueConstraint, create_engine, delete, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.engine import Engine, make_url


SCHEMA_VERSION = 1
ALLOWED_STORES = frozenset({
    "websites", "results", "metadata", "executions",
    "sites", "resources", "scans", "findings", "moduleData",
})


class DatabaseError(RuntimeError):
    pass


def _resolve_sqlserver_driver(database_url: str) -> str:
    """Add a registered SQL Server ODBC driver when the URL omits one."""
    url = make_url(database_url)
    query = dict(url.query)

    # Explicit ODBC connection strings and DSNs already carry driver selection.
    if query.get("odbc_connect") or query.get("dsn"):
        return database_url

    requested = query.get("driver")
    try:
        import pyodbc
        installed = pyodbc.drivers()
    except ImportError as exc:
        raise DatabaseError(
            "SQL Server was selected, but the Python package 'pyodbc' is missing. "
            "Install it with: python -m pip install -r requirements-sqlserver.txt"
        ) from exc
    except Exception as exc:
        raise DatabaseError(f"Could not enumerate installed ODBC drivers: {exc}") from exc

    by_name = {name.casefold(): name for name in installed}
    if requested:
        if str(requested).casefold() in by_name:
            return database_url
        available = ", ".join(installed) if installed else "none"
        raise DatabaseError(
            f"The configured SQL Server ODBC driver '{requested}' is not installed. "
            f"Detected drivers: {available}. Install Microsoft ODBC Driver 18 or 17 "
            "for SQL Server, or update AIH_DATABASE_URL to use an installed driver."
        )

    preferred = (
        "ODBC Driver 18 for SQL Server",
        "ODBC Driver 17 for SQL Server",
        "SQL Server",
        "SQL Server Native Client 11.0",
    )
    selected = next(
        (by_name[name.casefold()] for name in preferred if name.casefold() in by_name),
        None,
    )
    if selected is None:
        selected = next(
            (name for name in installed if "sql server" in name.casefold()),
            None,
        )
    if selected is None:
        available = ", ".join(installed) if installed else "none"
        raise DatabaseError(
            "SQL Server connection requested, but no SQL Server ODBC driver is "
            f"registered on this computer. Detected ODBC drivers: {available}. "
            "Install Microsoft ODBC Driver 18 for SQL Server (recommended) or "
            "ODBC Driver 17, then restart the Agent."
        )

    query["driver"] = selected
    resolved = url.set(query=query)
    print(f"[AIH Agent] SQL Server ODBC driver selected: {selected}")
    return resolved.render_as_string(hide_password=False)


class DatabaseAdapter:
    """Portable SQLAlchemy-backed key/value collection adapter."""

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

        connect_args: dict[str, Any] = {}
        if dialect == "sqlite":
            connect_args = {"check_same_thread": False, "timeout": 30}
        self.engine: Engine = create_engine(
            database_url,
            future=True,
            pool_pre_ping=True,
            connect_args=connect_args,
        )
        self.dialect = dialect
        self.metadata = MetaData()
        self.records = Table(
            "aih_records",
            self.metadata,
            Column("store_name", String(64), nullable=False),
            Column("record_key", String(512), nullable=False),
            Column("payload", Text, nullable=False),
            Column("updated_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint("store_name", "record_key", name="uq_aih_store_record"),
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

    def initialize(self) -> None:
        self.metadata.create_all(self.engine)

    @staticmethod
    def validate_store(store: str) -> str:
        if store not in ALLOWED_STORES:
            raise ValueError(f"Unknown data collection: {store}")
        return store

    @staticmethod
    def validate_key(key: str) -> str:
        if not key or len(key) > 512 or "\x00" in key:
            raise ValueError("Record key must contain 1 to 512 characters.")
        return key

    @staticmethod
    def _encode(value: Any) -> str:
        try:
            return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        except (TypeError, ValueError) as exc:
            raise ValueError("Record value must be valid JSON data.") from exc

    @staticmethod
    def _decode(payload: str) -> Any:
        return json.loads(payload)

    def get(self, store: str, key: str) -> Any | None:
        self.validate_store(store)
        self.validate_key(key)
        statement = select(self.records.c.payload).where(
            self.records.c.store_name == store,
            self.records.c.record_key == key,
        )
        with self.engine.connect() as connection:
            payload = connection.execute(statement).scalar_one_or_none()
        return self._decode(payload) if payload is not None else None

    def put(self, store: str, key: str, value: Any) -> None:
        self.validate_store(store)
        self.validate_key(key)
        payload = self._encode(value)
        now = datetime.now(timezone.utc)
        where = (
            (self.records.c.store_name == store)
            & (self.records.c.record_key == key)
        )

        # UPDATE-first avoids dialect-specific upsert syntax. A uniqueness race
        # is handled by retrying the UPDATE after the competing INSERT commits.
        with self.engine.begin() as connection:
            result = connection.execute(
                update(self.records)
                .where(where)
                .values(payload=payload, updated_at=now)
            )
            if result.rowcount:
                return
            try:
                connection.execute(insert(self.records).values(
                    store_name=store,
                    record_key=key,
                    payload=payload,
                    updated_at=now,
                ))
            except IntegrityError:
                # The transaction must be allowed to roll back before retrying.
                raise

    def upsert(self, store: str, key: str, value: Any) -> None:
        try:
            self.put(store, key, value)
        except IntegrityError:
            with self.engine.begin() as connection:
                connection.execute(
                    update(self.records)
                    .where(
                        self.records.c.store_name == store,
                        self.records.c.record_key == key,
                    )
                    .values(payload=self._encode(value), updated_at=datetime.now(timezone.utc))
                )

    def get_all(self, store: str) -> list[dict[str, Any]]:
        self.validate_store(store)
        statement = (
            select(self.records.c.record_key, self.records.c.payload)
            .where(self.records.c.store_name == store)
            .order_by(self.records.c.record_key)
        )
        with self.engine.connect() as connection:
            rows = connection.execute(statement).all()
        return [{"key": row.record_key, "value": self._decode(row.payload)} for row in rows]

    def delete(self, store: str, key: str) -> bool:
        self.validate_store(store)
        self.validate_key(key)
        statement = delete(self.records).where(
            self.records.c.store_name == store,
            self.records.c.record_key == key,
        )
        with self.engine.begin() as connection:
            result = connection.execute(statement)
        return bool(result.rowcount)

    def clear(self, store: str) -> int:
        self.validate_store(store)
        with self.engine.begin() as connection:
            result = connection.execute(
                delete(self.records).where(self.records.c.store_name == store)
            )
        return int(result.rowcount or 0)

    def info(self) -> dict[str, Any]:
        with self.engine.connect() as connection:
            count = connection.execute(
                select(self.records.c.store_name).distinct()
            ).all()
        return {
            "provider": self.dialect,
            "schemaVersion": SCHEMA_VERSION,
            "table": "aih_records",
            "stores": sorted(ALLOWED_STORES),
            "populatedStores": [row[0] for row in count],
        }

    def close(self) -> None:
        self.engine.dispose()
