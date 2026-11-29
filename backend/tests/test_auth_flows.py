"""End-to-end auth route tests: register, login, refresh, reset, OAuth, verification."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, create_engine, select

from src.main import app
from src.models import EmailVerifications, PasswordResetTokens, RefreshTokens, Users
from src.utils import create_token, hash_token, hashPassword

ENGINE = create_engine(
    "sqlite:///./test.db", connect_args={"check_same_thread": False}
)


def _email():
    return f"user-{uuid4().hex[:8]}@example.com"


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def _session():
    return Session(ENGINE)


def _add_user(email=None, password="password123", verified=True, provider="credentials"):
    with _session() as s:
        user = Users(
            email=email or _email(),
            name="Test",
            password=hashPassword(password) if password else None,
            provider=provider,
            verified=verified,
        )
        s.add(user)
        s.commit()
        s.refresh(user)
        return user


def _add_refresh(user_id, *, revoked=False, expires_in_days=7):
    raw = create_token()
    with _session() as s:
        s.add(
            RefreshTokens(
                user_id=user_id,
                token_hash=hash_token(raw),
                expires_at=datetime.now(UTC) + timedelta(days=expires_in_days),
                revoked=revoked,
            )
        )
        s.commit()
    return raw


class TestRegister:
    def test_register_success_creates_unverified_user(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_email_verification", AsyncMock(return_value=None)
        )
        email = _email()
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": email,
                "password": "password123",
                "passwordConfirmation": "password123",
            },
        )
        assert resp.status_code == 200
        with _session() as s:
            user = s.exec(select(Users).where(Users.email == email)).first()
            assert user is not None
            assert user.verified is False
            assert s.exec(
                select(EmailVerifications).where(EmailVerifications.user_id == user.id)
            ).first()

    def test_register_continues_when_email_send_fails(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_email_verification",
            AsyncMock(side_effect=RuntimeError("smtp down")),
        )
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": _email(),
                "password": "password123",
                "passwordConfirmation": "password123",
            },
        )
        assert resp.status_code == 200

    def test_register_password_mismatch(self, client):
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": _email(),
                "password": "password123",
                "passwordConfirmation": "different",
            },
        )
        assert resp.status_code == 400

    def test_register_duplicate_email(self, client):
        user = _add_user()
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": user.email,
                "password": "password123",
                "passwordConfirmation": "password123",
            },
        )
        assert resp.status_code == 400

    def test_register_short_password(self, client):
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": _email(),
                "password": "short",
                "passwordConfirmation": "short",
            },
        )
        assert resp.status_code == 400

    def test_register_rejects_foreign_origin(self, client):
        resp = client.post(
            "/api/auth/register",
            json={
                "name": "New",
                "email": _email(),
                "password": "password123",
                "passwordConfirmation": "password123",
            },
            headers={"origin": "https://evil.example"},
        )
        assert resp.status_code == 403


class TestLogin:
    def test_login_success_sets_cookies(self, client):
        user = _add_user()
        resp = client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "password123"},
        )
        assert resp.status_code == 200
        assert "jwt" in resp.cookies
        assert "refresh_token" in resp.cookies

    def test_login_unknown_email(self, client):
        resp = client.post(
            "/api/auth/login",
            json={"email": _email(), "password": "password123"},
        )
        assert resp.status_code == 400

    def test_login_wrong_password(self, client):
        user = _add_user()
        resp = client.post(
            "/api/auth/login", json={"email": user.email, "password": "wrong-pass"}
        )
        assert resp.status_code == 400

    def test_login_unverified_user(self, client):
        user = _add_user(verified=False)
        resp = client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "password123"},
        )
        assert resp.status_code == 403

    def test_login_oauth_account(self, client):
        user = _add_user(provider="google", password=None)
        resp = client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "password123"},
        )
        assert resp.status_code == 400
        assert "google" in resp.json()["error"]

    def test_login_without_password_set(self, client):
        user = _add_user(password=None)
        resp = client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "password123"},
        )
        assert resp.status_code == 400
        assert "No password set" in resp.json()["error"]

    def test_login_unexpected_error_returns_500(self, client, monkeypatch):
        def boom(*args, **kwargs):
            raise RuntimeError("db exploded")

        monkeypatch.setattr("src.routes.auth.createAccessToken", boom)
        user = _add_user()
        resp = client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "password123"},
        )
        assert resp.status_code == 500


class TestRefresh:
    def test_refresh_missing_cookie(self, client):
        client.cookies.clear()
        assert client.post("/api/auth/refresh").status_code == 401

    def test_refresh_rotates_tokens(self, client):
        user = _add_user()
        raw = _add_refresh(user.id)
        client.cookies.set("refresh_token", raw, path="/api/auth/refresh")
        resp = client.post("/api/auth/refresh")
        assert resp.status_code == 200
        assert "jwt" in resp.cookies
        with _session() as s:
            rows = s.exec(
                select(RefreshTokens).where(RefreshTokens.user_id == user.id)
            ).all()
            assert len(rows) == 2
            assert sum(1 for r in rows if r.revoked) == 1

    def test_refresh_revoked_token(self, client):
        user = _add_user()
        raw = _add_refresh(user.id, revoked=True)
        client.cookies.set("refresh_token", raw, path="/api/auth/refresh")
        assert client.post("/api/auth/refresh").status_code == 401

    def test_refresh_expired_token(self, client):
        user = _add_user()
        raw = _add_refresh(user.id, expires_in_days=-1)
        client.cookies.set("refresh_token", raw, path="/api/auth/refresh")
        assert client.post("/api/auth/refresh").status_code == 401

    def test_refresh_unknown_token(self, client):
        client.cookies.set("refresh_token", "nope", path="/api/auth/refresh")
        assert client.post("/api/auth/refresh").status_code == 401

    def test_refresh_user_deleted(self, client):
        user = _add_user()
        raw = _add_refresh(user.id)
        with _session() as s:
            s.delete(s.get(Users, user.id))
            s.commit()
        client.cookies.set("refresh_token", raw, path="/api/auth/refresh")
        assert client.post("/api/auth/refresh").status_code == 401


class TestLogout:
    def test_logout_revokes_refresh_token(self, client):
        user = _add_user()
        raw = _add_refresh(user.id)
        client.cookies.set("refresh_token", raw, path="/")
        resp = client.post("/api/auth/logout")
        assert resp.status_code == 200
        with _session() as s:
            row = s.exec(
                select(RefreshTokens).where(
                    RefreshTokens.token_hash == hash_token(raw)
                )
            ).first()
            assert row.revoked is True

    def test_logout_without_cookie(self, client):
        client.cookies.clear()
        assert client.post("/api/auth/logout").status_code == 200


class TestEmailVerification:
    def test_verify_email_success(self, client):
        user = _add_user(verified=False)
        raw = create_token()
        with _session() as s:
            s.add(
                EmailVerifications(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                )
            )
            s.commit()
        resp = client.post("/api/auth/email-verification", json={"token": raw})
        assert resp.status_code == 200
        with _session() as s:
            assert s.get(Users, user.id).verified is True

    def test_verify_email_missing_token(self, client):
        assert (
            client.post("/api/auth/email-verification", json={}).status_code == 400
        )

    def test_verify_email_unknown_token(self, client):
        resp = client.post("/api/auth/email-verification", json={"token": "bad"})
        assert resp.status_code == 400

    def test_verify_email_expired_token(self, client):
        user = _add_user(verified=False)
        raw = create_token()
        with _session() as s:
            s.add(
                EmailVerifications(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) - timedelta(minutes=1),
                )
            )
            s.commit()
        resp = client.post("/api/auth/email-verification", json={"token": raw})
        assert resp.status_code == 400
        assert "expired" in resp.json()["error"].lower()

    def test_verify_email_already_used(self, client):
        user = _add_user(verified=False)
        raw = create_token()
        with _session() as s:
            s.add(
                EmailVerifications(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                    used=True,
                )
            )
            s.commit()
        assert (
            client.post("/api/auth/email-verification", json={"token": raw}).status_code
            == 400
        )

    def test_verify_email_user_missing(self, client):
        raw = create_token()
        with _session() as s:
            s.add(
                EmailVerifications(
                    user_id=999999,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                )
            )
            s.commit()
        resp = client.post("/api/auth/email-verification", json={"token": raw})
        assert resp.status_code == 400


class TestResendVerification:
    def test_resend_success(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_email_verification", AsyncMock(return_value=None)
        )
        user = _add_user(verified=False)
        resp = client.post("/api/auth/resend-verification", json={"email": user.email})
        assert resp.status_code == 200

    def test_resend_unknown_user(self, client):
        resp = client.post(
            "/api/auth/resend-verification", json={"email": _email()}
        )
        assert resp.status_code == 404

    def test_resend_already_verified(self, client):
        user = _add_user()
        resp = client.post("/api/auth/resend-verification", json={"email": user.email})
        assert resp.status_code == 400

    def test_resend_email_failure_still_ok(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_email_verification",
            AsyncMock(side_effect=RuntimeError("smtp down")),
        )
        user = _add_user(verified=False)
        assert (
            client.post(
                "/api/auth/resend-verification", json={"email": user.email}
            ).status_code
            == 200
        )


class TestPasswordReset:
    def test_request_unknown_email_is_not_enumerated(self, client):
        resp = client.post(
            "/api/auth/password-reset/request", json={"email": _email()}
        )
        assert resp.status_code == 200
        assert "If the email exists" in resp.json()["message"]

    def test_request_creates_token(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_password_reset_email", AsyncMock(return_value=None)
        )
        user = _add_user()
        resp = client.post(
            "/api/auth/password-reset/request", json={"email": user.email}
        )
        assert resp.status_code == 200
        with _session() as s:
            assert s.exec(
                select(PasswordResetTokens).where(
                    PasswordResetTokens.user_id == user.id
                )
            ).first()

    def test_request_email_failure_still_ok(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.send_password_reset_email",
            AsyncMock(side_effect=RuntimeError("smtp down")),
        )
        user = _add_user()
        assert (
            client.post(
                "/api/auth/password-reset/request", json={"email": user.email}
            ).status_code
            == 200
        )

    def test_confirm_invalid_token(self, client):
        resp = client.post(
            "/api/auth/password-reset/confirm",
            json={"token": "bad", "new_password": "newpassword1"},
        )
        assert resp.status_code == 400

    def test_confirm_expired_token(self, client):
        user = _add_user()
        raw = create_token()
        with _session() as s:
            s.add(
                PasswordResetTokens(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) - timedelta(minutes=1),
                )
            )
            s.commit()
        resp = client.post(
            "/api/auth/password-reset/confirm",
            json={"token": raw, "new_password": "newpassword1"},
        )
        assert resp.status_code == 400
        assert "expired" in resp.json()["error"].lower()

    def test_confirm_used_token(self, client):
        user = _add_user()
        raw = create_token()
        with _session() as s:
            s.add(
                PasswordResetTokens(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                    used=True,
                )
            )
            s.commit()
        resp = client.post(
            "/api/auth/password-reset/confirm",
            json={"token": raw, "new_password": "newpassword1"},
        )
        assert resp.status_code == 400

    def test_confirm_success_changes_password(self, client):
        user = _add_user()
        raw = create_token()
        with _session() as s:
            s.add(
                PasswordResetTokens(
                    user_id=user.id,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                )
            )
            s.commit()
        resp = client.post(
            "/api/auth/password-reset/confirm",
            json={"token": raw, "new_password": "newpassword1"},
        )
        assert resp.status_code == 200
        login = client.post(
            "/api/auth/login", json={"email": user.email, "password": "newpassword1"}
        )
        assert login.status_code == 200

    def test_confirm_missing_user(self, client):
        raw = create_token()
        with _session() as s:
            s.add(
                PasswordResetTokens(
                    user_id=999999,
                    token_hash=hash_token(raw),
                    expires_at=datetime.now(UTC) + timedelta(minutes=5),
                )
            )
            s.commit()
        resp = client.post(
            "/api/auth/password-reset/confirm",
            json={"token": raw, "new_password": "newpassword1"},
        )
        assert resp.status_code == 400


class TestGoogleOAuth:
    def test_google_redirects_to_accounts(self, client):
        resp = client.get("/api/auth/google", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert "accounts.google.com" in resp.headers["location"]

    def test_callback_rejects_bad_token_exchange(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.requests.post",
            MagicMock(return_value=MagicMock(status_code=400)),
        )
        resp = client.get("/api/auth/google/callback?code=x", follow_redirects=False)
        assert resp.status_code == 400

    def test_callback_rejects_bad_userinfo(self, client, monkeypatch):
        monkeypatch.setattr(
            "src.routes.auth.requests.post",
            MagicMock(return_value=MagicMock(status_code=200, json=lambda: {"access_token": "a"})),
        )
        monkeypatch.setattr(
            "src.routes.auth.requests.get",
            MagicMock(return_value=MagicMock(status_code=401)),
        )
        resp = client.get("/api/auth/google/callback?code=x", follow_redirects=False)
        assert resp.status_code == 400

    def test_callback_creates_google_user(self, client, monkeypatch):
        email = _email()
        monkeypatch.setattr(
            "src.routes.auth.requests.post",
            MagicMock(return_value=MagicMock(status_code=200, json=lambda: {"access_token": "a"})),
        )
        monkeypatch.setattr(
            "src.routes.auth.requests.get",
            MagicMock(
                return_value=MagicMock(
                    status_code=200,
                    json=lambda: {"email": email, "name": "Google User"},
                )
            ),
        )
        resp = client.get("/api/auth/google/callback?code=x", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert "dashboard" in resp.headers["location"]
        with _session() as s:
            user = s.exec(select(Users).where(Users.email == email)).first()
            assert user.provider == "google"
            assert user.verified is True

    def test_callback_existing_google_user(self, client, monkeypatch):
        email = _email()
        _add_user(email=email, provider="google", password=None)
        monkeypatch.setattr(
            "src.routes.auth.requests.post",
            MagicMock(return_value=MagicMock(status_code=200, json=lambda: {"access_token": "a"})),
        )
        monkeypatch.setattr(
            "src.routes.auth.requests.get",
            MagicMock(
                return_value=MagicMock(
                    status_code=200, json=lambda: {"email": email, "name": "G"}
                )
            ),
        )
        resp = client.get("/api/auth/google/callback?code=x", follow_redirects=False)
        assert resp.status_code in (302, 307)

    def test_callback_conflicting_provider_redirects_with_error(self, client, monkeypatch):
        email = _email()
        _add_user(email=email)
        monkeypatch.setattr(
            "src.routes.auth.requests.post",
            MagicMock(return_value=MagicMock(status_code=200, json=lambda: {"access_token": "a"})),
        )
        monkeypatch.setattr(
            "src.routes.auth.requests.get",
            MagicMock(
                return_value=MagicMock(
                    status_code=200, json=lambda: {"email": email, "name": "G"}
                )
            ),
        )
        resp = client.get("/api/auth/google/callback?code=x", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert "error" in resp.headers["location"]
