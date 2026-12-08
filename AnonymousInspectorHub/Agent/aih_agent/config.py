from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    database_url: str
    token: str
    allowed_origins: tuple[str, ...]


def _load_token() -> str:
    configured = os.getenv("AIH_AGENT_TOKEN", "").strip()
    if configured:
        return configured

    token_file = Path(os.getenv("AIH_AGENT_TOKEN_FILE", ".agent-token"))
    if token_file.exists():
        token = token_file.read_text(encoding="utf-8").strip()
        if token:
            return token

    token = secrets.token_urlsafe(40)
    token_file.write_text(token + "\n", encoding="utf-8")
    try:
        token_file.chmod(0o600)
    except OSError:
        pass
    print(f"[AIH Agent] Generated Bearer token and saved it to {token_file.resolve()}")
    print(f"[AIH Agent] Bearer token: {token}")
    print("[AIH Agent] Copy this token into AIH WebAPI settings. It will not be printed again.")
    return token


def load_settings() -> Settings:
    origins = tuple(
        item.strip()
        for item in os.getenv("AIH_AGENT_ALLOWED_ORIGINS", "").split(",")
        if item.strip()
    )
    return Settings(
        host=os.getenv("AIH_AGENT_HOST", "127.0.0.1").strip() or "127.0.0.1",
        port=int(os.getenv("AIH_AGENT_PORT", "8787")),
        database_url=os.getenv("AIH_DATABASE_URL", "sqlite:///./aih-agent.db").strip(),
        token=_load_token(),
        allowed_origins=origins,
    )
