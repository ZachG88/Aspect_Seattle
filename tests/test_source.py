import io
import socket
import ssl
import threading
from email.message import Message
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from ingest import source

FILE = bytes(range(256)) * 20_000


class Reply(io.BytesIO):
    status = 200
    headers = Message()


class Publisher(ThreadingHTTPServer):
    """A server on this computer that drops the connection after some bytes."""

    def __init__(
        self,
        drops,
        *,
        etag='"one"',
        resumes=True,
        content=FILE,
        chunked=False,
        part=None,
    ):
        super().__init__(("127.0.0.1", 0), Handler)
        self.drops = list(drops)
        self.etag, self.resumes, self.content = etag, resumes, content
        self.chunked = chunked  # Gives no length at first, as some lists do.
        self.part = part  # Wrong headers for the rest of the file.
        self.asked = []
        self.url = f"http://127.0.0.1:{self.server_port}/file.zip"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        site = self.server
        site.asked.append((self.headers["Range"], self.headers["If-Range"]))
        step = site.drops.pop(0) if site.drops else None
        if isinstance(step, dict):  # The publisher replaces the file.
            site.content, site.etag, step = step["content"], step["etag"], None
        if isinstance(step, tuple):  # An error, such as 503.
            self.send_error(step[0])
            return
        body = site.content
        asked = self.headers["Range"]
        etag, chunked = site.etag, site.chunked
        if asked and site.resumes and self.headers["If-Range"] == site.etag:
            start, chunked = int(asked.removeprefix("bytes=").removesuffix("-")), False
            if start == len(body):
                self.send_error(416)
                return
            sent = f"bytes {start}-{len(body) - 1}/{len(body)}"
            if site.part:
                sent, etag = site.part.get("range", sent), site.part.get("etag", etag)
            self.send_response(206)
            self.send_header("Content-Range", sent)
            body = body[start:]
        else:
            self.send_response(200)
        if etag:
            self.send_header("ETag", etag)
        if chunked:
            self.send_header("Transfer-Encoding", "chunked")
        else:
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if chunked:
            parts = [body[i : i + 100_000] for i in range(0, len(body), 100_000)]
            kept = parts if step is None else parts[: -(-step // 100_000)]
            for part in kept:
                self.wfile.write(f"{len(part):x}\r\n".encode() + part + b"\r\n")
            if step is None:
                self.wfile.write(b"0\r\n\r\n")
        else:
            self.wfile.write(body[:step])
        self.wfile.flush()
        self.connection.shutdown(socket.SHUT_RDWR)
        self.close_connection = True

    def log_message(self, *_):
        pass


@pytest.fixture
def publish(monkeypatch):
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    waits = []
    monkeypatch.setattr(source.time, "sleep", waits.append)
    running = []

    def start(*args, **kwargs):
        site = Publisher(*args, **kwargs)
        site.waits = waits
        threading.Thread(target=site.serve_forever, daemon=True).start()
        running.append(site)
        return site

    yield start
    for site in running:
        site.shutdown()
        site.server_close()


def test_an_error_sent_as_success_is_an_error(monkeypatch):
    def urlopen(url, *, timeout, context):
        assert context.verify_mode == ssl.CERT_REQUIRED
        assert context.get_ca_certs()
        return Reply(b'{"error": {"code": 400, "message": "Invalid query"}}')

    monkeypatch.setattr(source, "urlopen", urlopen)
    with pytest.raises(ValueError, match="Invalid query"):
        source.fetch_json("https://example.org")


def test_certificates_are_checked_when_the_system_has_none(monkeypatch, tmp_path):
    monkeypatch.setenv("SSL_CERT_FILE", str(tmp_path / "missing.pem"))
    monkeypatch.setenv("SSL_CERT_DIR", str(tmp_path))
    assert ssl.create_default_context().get_ca_certs() == []

    context = source.trusted_certificates()
    assert context.get_ca_certs()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname


def test_files_are_downloaded_with_checked_certificates(monkeypatch):
    def urlopen(request, *, timeout, context):
        assert request.full_url == "https://example.org/file.zip"
        # One publisher refuses Python's default name.
        assert "python" not in request.get_header("User-agent").lower()
        assert context.verify_mode == ssl.CERT_REQUIRED
        assert context.get_ca_certs()
        return Reply(b"content")

    monkeypatch.setattr(source, "urlopen", urlopen)
    assert source.fetch_bytes("https://example.org/file.zip") == b"content"


def test_a_dropped_download_goes_on_from_where_it_stopped(publish, capsys):
    site = publish([2_000_000, 1_500_000])
    assert source.fetch_bytes(site.url) == FILE
    assert site.asked == [
        (None, None),
        ("bytes=2000000-", '"one"'),
        ("bytes=3500000-", '"one"'),
    ]
    assert site.waits == [2, 4]
    told = capsys.readouterr().err
    assert "closed early after 2 of 5 MB. Trying again (2 of 5)." in told


def test_a_download_starts_over_when_the_file_changed(publish):
    new = b"new" * 1_000_000
    site = publish([2_000_000, {"content": new, "etag": '"two"'}])
    assert source.fetch_bytes(site.url) == new


@pytest.mark.parametrize("etag", [None, 'W/"one"'])
def test_a_download_starts_over_when_its_version_is_unknown(publish, etag):
    site = publish([2_000_000], etag=etag)
    assert source.fetch_bytes(site.url) == FILE
    assert site.asked == [(None, None), (None, None)]


def test_a_download_starts_over_when_the_server_cannot_resume(publish):
    site = publish([2_000_000], resumes=False)
    assert source.fetch_bytes(site.url) == FILE


def test_a_download_that_keeps_dropping_says_what_to_do(publish):
    site = publish([1_000_000] * 5)
    with pytest.raises(
        source.DownloadError,
        match=r"127\.0\.0\.1: .* after 5 of 5 MB\. Gave up after 5 tries\."
        " Check your internet connection, then run this again",
    ):
        source.fetch_bytes(site.url)
    assert len(site.asked) == 5


def test_a_short_reply_without_a_length_at_first_is_not_complete(publish):
    site = publish([2_000_000, 1_000_000], chunked=True)
    assert source.fetch_bytes(site.url) == FILE
    # The bytes before each drop are kept.
    assert [asked for asked, _ in site.asked] == [
        None,
        "bytes=2000000-",
        "bytes=3000000-",
    ]


def test_a_download_that_drops_after_its_last_byte_starts_over(publish):
    site = publish([len(FILE)], chunked=True)
    assert source.fetch_bytes(site.url) == FILE
    assert [asked for asked, _ in site.asked] == [None, f"bytes={len(FILE)}-", None]


@pytest.mark.parametrize(
    "part",
    [
        {"etag": '"two"'},
        {"range": f"bytes 1000000-{len(FILE) - 1}/{len(FILE)}"},
        {"range": f"bytes 2000000-{len(FILE)}/{len(FILE) + 1}"},
        {"range": ""},
    ],
    ids=["another version", "wrong start", "another size", "no range"],
)
def test_only_the_rest_of_the_same_file_is_joined(publish, part):
    site = publish([2_000_000], part=part)
    assert source.fetch_bytes(site.url) == FILE
    assert [asked for asked, _ in site.asked] == [None, "bytes=2000000-", None]


@pytest.mark.parametrize(
    "error", [ConnectionResetError("reset by peer"), TimeoutError("timed out")]
)
def test_a_reset_or_a_timeout_is_tried_again(monkeypatch, publish, error):
    site = publish([])
    urlopen = source.urlopen
    replies = []

    class Failing(Reply):
        headers = Message()
        headers["ETag"] = '"one"'
        headers["Content-Length"] = str(len(FILE))

        def read(self, size=-1):
            if self.tell() == 2_000_000:
                raise error
            return super().read(size)

    def first_fails(request, **kwargs):
        replies.append(request)
        if len(replies) == 1:
            return Failing(FILE[:2_000_000])
        return urlopen(request, **kwargs)

    monkeypatch.setattr(source, "urlopen", first_fails)
    assert source.fetch_bytes(site.url) == FILE
    assert site.asked == [("bytes=2000000-", '"one"')]


def test_lists_survive_a_dropped_connection_too(publish):
    site = publish([10, (503,), (429,)], content=b'{"features": [1, 2, 3]}')
    assert source.fetch_json(site.url) == {"features": [1, 2, 3]}


def test_a_refused_request_is_not_repeated(publish):
    site = publish([(404,)])
    with pytest.raises(source.HTTPError, match="404"):
        source.fetch_bytes(site.url)
    assert len(site.asked) == 1


def test_an_untrusted_certificate_is_not_tried_again(monkeypatch):
    asked = []

    def urlopen(request, *, timeout, context):
        asked.append(request)
        raise source.URLError(ssl.SSLCertVerificationError("self-signed"))

    monkeypatch.setattr(source, "urlopen", urlopen)
    with pytest.raises(source.URLError, match="self-signed"):
        source.fetch_bytes("https://example.org/file.zip")
    assert len(asked) == 1
