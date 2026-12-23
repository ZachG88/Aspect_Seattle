"""Read from a publisher's web service."""

import json
import ssl
import sys
import time
from collections.abc import Callable
from http.client import HTTPException, IncompleteRead
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import certifi

Fetch = Callable[[str], Any]

TRIES = 5
CHUNK = 1024 * 1024


class DownloadError(Exception):
    """The connection kept failing."""


def fetch_json(url: str) -> Any:
    reply = json.loads(_download(Request(url)))
    # Some sources report errors with a 200 status.
    if isinstance(reply, dict) and "error" in reply:
        raise ValueError(f"the source returned an error: {reply['error']}")
    return reply


def fetch_bytes(url: str) -> bytes:
    # Kitsap Transit's server refuses Python's default name for itself.
    return _download(Request(url, headers={"User-Agent": "transit-schedule-loader"}))


def _download(request: Request) -> bytes:
    """Read a whole reply, going on from where it stopped if the connection drops.

    A refused request is an error at once, because asking again would not help.
    """
    data = bytearray()
    size = version = None
    for tried in range(1, TRIES + 1):
        if data and version:
            # The server sends the rest only if the file is still the same one.
            request.add_header("Range", f"bytes={len(data)}-")
            request.add_header("If-Range", version)
        else:
            request.remove_header("Range")
            request.remove_header("If-range")
        try:
            with urlopen(
                request, timeout=120, context=trusted_certificates()
            ) as response:
                if response.status == 206:
                    sent = response.headers["Content-Range"] or ""
                    if not sent.startswith(f"bytes {len(data)}-"):
                        raise ValueError(f"asked for the rest of a file but got {sent}")
                else:
                    data.clear()
                    length = response.headers["Content-Length"]
                    size = int(length) if length else None
                    version = _version(response.headers["ETag"])
                while chunk := response.read(CHUNK):
                    data += chunk
            if size is None or len(data) == size:
                return bytes(data)
            reason = "the connection closed early"
        except HTTPError as error:
            if error.code < 500:
                raise
            reason = str(error)
        except IncompleteRead as error:
            data += error.partial
            reason = "the connection closed early"
        except (URLError, HTTPException, OSError) as error:
            cause = getattr(error, "reason", error)
            if isinstance(cause, ssl.SSLCertVerificationError):
                raise
            reason = str(cause) or type(cause).__name__

        problem = f"{urlsplit(request.full_url).hostname}: {reason}"
        if data:
            problem += f" after {len(data) / 1e6:.0f}"
            problem += f" of {size / 1e6:.0f} MB" if size else " MB"
        if tried < TRIES:
            print(f"{problem}. Trying again ({tried + 1} of {TRIES}).", file=sys.stderr)
            time.sleep(2**tried)
    raise DownloadError(
        f"{problem}. Gave up after {TRIES} tries."
        " Check your internet connection, then run this again."
    )


def _version(etag: str | None) -> str | None:
    """The file's exact version. A weak tag only says that it is much the same."""
    return None if not etag or etag.startswith("W/") else etag


def trusted_certificates() -> ssl.SSLContext:
    """Trust the system's certificates and certifi's.

    Python installed by uv on a Mac may not find the system's.
    """
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    return context
