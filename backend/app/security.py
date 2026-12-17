"""Refuse requests that are addressed to any host but this PC.

The server binds to 127.0.0.1, but a web page open in the same browser can
still reach it through DNS rebinding: it points its own domain at 127.0.0.1,
and the browser then treats calls to the local API as same-origin, so CORS
does not stop them. Such a request still carries the page's domain in its
Host header, so answering only to local host names blocks it (#14).
"""

from __future__ import annotations

from collections.abc import Iterable

from starlette.datastructures import Headers
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Receive, Scope, Send

LOCAL_HOSTS: tuple[str, ...] = ("127.0.0.1", "localhost", "::1")


def host_name(header: str) -> str:
    """The host part of a Host header, lower-cased, without its port or IPv6 brackets."""
    header = header.strip().lower()
    if header.startswith("["):
        end = header.find("]")
        return header[1:end] if end != -1 else ""
    return header.split(":", 1)[0]


class LocalHostOnlyMiddleware:
    """Answer HTTP 400 to any request whose Host isn't one of `allowed_hosts`, on any port."""

    def __init__(self, app: ASGIApp, allowed_hosts: Iterable[str]) -> None:
        self.app = app
        self.allowed = {host.lower() for host in allowed_hosts}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        if host_name(Headers(scope=scope).get("host", "")) in self.allowed:
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        response = PlainTextResponse(
            "Invalid Host header. This local server only answers requests addressed to "
            "127.0.0.1 or localhost.",
            status_code=400,
        )
        await response(scope, receive, send)
