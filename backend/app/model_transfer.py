"""Resumable file transfers for the optional local model setup."""

from __future__ import annotations

import re
import urllib.request
from collections.abc import Callable
from pathlib import Path

CHUNK = 1024 * 1024


def stage(
    url: str,
    target: Path,
    progress: Callable[[tuple[int, int | None]], None],
    open_url=urllib.request.urlopen,
) -> None:
    """Keep incomplete transfers for the next attempt."""
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    offset = partial.stat().st_size if partial.exists() else 0
    headers = {"Range": f"bytes={offset}-"} if offset else {}
    request = urllib.request.Request(url, headers=headers)
    with open_url(request, timeout=60) as response:
        length = response.headers.get("Content-Length")
        remaining = int(length) if length is not None else None
        total = offset + remaining if remaining is not None else None
        if offset:
            match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", ""))
            if response.status != 206 or not match or int(match[1]) != offset:
                raise OSError("The server could not resume this download. The partial file was kept.")
            end, total = int(match[2]), int(match[3])
            if end < offset or end >= total or (remaining is not None and end - offset + 1 != remaining):
                raise OSError("The server returned an incomplete resume range.")
        elif response.status != 200:
            raise OSError(f"Unexpected download response: {response.status}")
        done = offset
        with partial.open("ab" if offset else "wb") as output:
            progress((done, total))
            while chunk := response.read(CHUNK):
                output.write(chunk)
                done += len(chunk)
                progress((done, total))
        if total is not None and done != total:
            raise OSError("The download ended early. The partial file was kept.")
    partial.rename(target)
