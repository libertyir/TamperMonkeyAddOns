from __future__ import annotations

import uvicorn

from aih_agent.config import load_settings


if __name__ == "__main__":
    settings = load_settings()
    uvicorn.run(
        "aih_agent.app:app",
        host=settings.host,
        port=settings.port,
        reload=False,
        access_log=False,
    )
