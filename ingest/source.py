"""Read from a publisher's web service."""

import json
import ssl
from collections.abc import Callable
from typing import Any
from urllib.request import urlopen

import certifi

Fetch = Callable[[str], Any]


def fetch_json(url: str) -> Any:
    with urlopen(url, timeout=120, context=trusted_certificates()) as response:
        reply = json.load(response)
    # Some sources report errors with a 200 status.
    if isinstance(reply, dict) and "error" in reply:
        raise ValueError(f"the source returned an error: {reply['error']}")
    return reply


def trusted_certificates() -> ssl.SSLContext:
    """Trust the system's certificates and certifi's.

    Python installed by uv on a Mac may not find the system's.
    """
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    return context
