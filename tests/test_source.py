import ssl

import pytest

from ingest import source


def test_an_error_sent_as_success_is_an_error(monkeypatch):
    class Reply:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def read(self):
            return b'{"error": {"code": 400, "message": "Invalid query"}}'

    def urlopen(url, *, timeout, context):
        assert context.verify_mode == ssl.CERT_REQUIRED
        assert context.get_ca_certs()
        return Reply()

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
