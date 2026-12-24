"""Regression tests for P0 security hardening."""
from __future__ import annotations

import io
import pytest

from app.api.v1.routes import auth as auth_routes
from app.services.storage_service import StorageService
from app.services.upload_service import UploadService


def test_cors_blocks_arbitrary_origin(client):
    r = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert r.headers.get("access-control-allow-origin") != "https://evil.example.com"


def test_login_failed_attempt_rate_limit(client):
    auth_routes._failed_login_limiter.clear()
    for _ in range(10):
        r = client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "203.0.113.10"},
            json={"username": "admin", "password": "wrongpassword"},
        )
        assert r.status_code == 401
    blocked = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "203.0.113.10"},
        json={"username": "admin", "password": "wrongpassword"},
    )
    assert blocked.status_code == 429
    # Different IP is unaffected.
    ok = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "203.0.113.11"},
        json={"username": "admin", "password": "admin123"},
    )
    assert ok.status_code == 200
    auth_routes._failed_login_limiter.clear()


def test_upload_rejects_fake_image_and_oversized_file(client, auth_headers):
    # Fake JPEG bytes
    r_fake = client.post(
        "/api/v1/uploads",
        headers=auth_headers,
        files={"file": ("evil.jpg", b"not-a-real-image", "image/jpeg")},
    )
    assert r_fake.status_code == 400

    # Bad extension even with JPEG header
    r_ext = client.post(
        "/api/v1/uploads",
        headers=auth_headers,
        files={"file": ("shell.php", b"\xff\xd8\xff\xe0abc", "image/jpeg")},
    )
    assert r_ext.status_code == 400

    # Over 10 MB limit
    big = b"\xff\xd8\xff" + (b"a" * (UploadService.MAX_FILE_SIZE + 10))
    r_big = client.post(
        "/api/v1/uploads",
        headers=auth_headers,
        files={"file": ("huge.jpg", big, "image/jpeg")},
    )
    assert r_big.status_code == 413


def test_local_storage_blocks_path_traversal():
    svc = StorageService()
    if svc._r2_enabled:
        pytest.skip("R2 enabled in environment")
    with pytest.raises(ValueError):
        svc._upload_local(io.BytesIO(b"x"), "../escape.jpg")
