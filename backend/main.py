from __future__ import annotations
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Any, Literal

import jwt
from dotenv import load_dotenv
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, EmailStr, StringConstraints
from pwdlib import PasswordHash
from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, UniqueConstraint, create_engine, func, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.types import TypeDecorator


ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")


def normalize_db_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = normalize_db_url(os.getenv("DATABASE_URL", "postgresql+psycopg://foodhub:foodhub@localhost:5432/foodhub"))
# Only for local development without SMTP: echo the OTP in the send-otp response. NEVER enable in production.
DEV_EXPOSE_OTP = os.getenv("DEV_EXPOSE_OTP", "").strip().lower() in {"1", "true", "yes"}
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "")
EMAIL_HASH_SECRET = os.getenv("EMAIL_HASH_SECRET", "")
TOKEN_TTL_HOURS = int(os.getenv("TOKEN_TTL_HOURS", "24"))
engine = create_engine(DATABASE_URL, pool_pre_ping=True, pool_recycle=300)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
password_hasher = PasswordHash.recommended()
bearer = HTTPBearer(auto_error=False)


SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "KhalLaas FoodHub <noreply@khalaas.com>")


def send_otp_email(to_email: str, otp: str, user_name: str = "") -> bool:
    """Send OTP via SMTP if configured, otherwise log to console."""
    if SMTP_HOST and SMTP_USER and SMTP_PASSWORD:
        try:
            import smtplib
            from email.mime.multipart import MIMEMultipart
            from email.mime.text import MIMEText
            msg = MIMEMultipart("alternative")
            msg["Subject"] = f"{otp} is your খাlLaas Account Verification Code"
            msg["From"] = SMTP_FROM
            msg["To"] = to_email

            html = f"""
            <div style="font-family: Arial, sans-serif; background: #07192f; color: #f8fafc; padding: 28px; border-radius: 16px; max-width: 480px; margin: auto; border: 1px solid #1b3d6a;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h2 style="color: #f97316; margin: 0; font-size: 24px; font-weight: 800;">খাlLaas — FoodHub</h2>
                    <p style="color: #94a3b8; font-size: 13px; margin: 4px 0 0 0;">Free Ad Wall & Restaurant Platform</p>
                </div>
                <p style="font-size: 15px; line-height: 1.5;">Hello <b>{user_name or 'Foodie'}</b>,</p>
                <p style="font-size: 14px; color: #cbd5e1; line-height: 1.5;">Use the one-time verification code (OTP) below to verify your email address and activate your account to run ads:</p>
                <div style="background: #0c233f; padding: 18px; border-radius: 12px; text-align: center; margin: 24px 0; border: 1px dashed #38bdf8;">
                    <span style="font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #38bdf8; font-family: monospace;">{otp}</span>
                </div>
                <p style="color: #94a3b8; font-size: 12px; line-height: 1.4;">This verification code is valid for <b>10 minutes</b>. If you did not request this code, you can safely ignore this email.</p>
                <hr style="border: none; border-top: 1px solid #1b3d6a; margin: 20px 0;" />
                <p style="color: #64748b; font-size: 11px; text-align: center; margin: 0;">&copy; খাlLaas FoodHub • Dhaka Street Food & Free Ad Wall</p>
            </div>
            """
            msg.attach(MIMEText(html, "html"))
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=8) as server:
                server.starttls()
                server.login(SMTP_USER, SMTP_PASSWORD)
                server.sendmail(SMTP_FROM, [to_email], msg.as_string())
            print(f"[AUTH OTP] Email successfully dispatched to {to_email}")
            return True
        except Exception as e:
            print(f"[AUTH OTP] SMTP error ({e}). Falling back to local display.")
            return False
    else:
        print("\n" + "=" * 50)
        print(f"📧 [KHALLAAS OTP] Verification code for {to_email}: [{otp}]")
        print("=" * 50 + "\n")
        return False


class Base(DeclarativeBase):
    pass


class EmailOTP(Base):
    __tablename__ = "email_otps"
    email_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(180), nullable=False)
    otp_code: Mapped[str] = mapped_column(String(64), nullable=False)  # HMAC digest, never the plain code
    created_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    expires_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0)


class FlexibleJSON(TypeDecorator):
    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        return dialect.type_descriptor(JSONB() if dialect.name == "postgresql" else JSON())


class User(Base):
    __tablename__ = "users"
    email_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str | None] = mapped_column(String(180), nullable=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    created_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Cart(Base):
    __tablename__ = "carts"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(String(4000), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(40), nullable=False, default="Food Cart")
    cuisines: Mapped[list[str]] = mapped_column(FlexibleJSON, nullable=False, default=list)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    address: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    price: Mapped[str] = mapped_column(String(20), nullable=False, default="৳")
    photos: Mapped[list[str]] = mapped_column(FlexibleJSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    review_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hygiene_rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    delivery: Mapped[str] = mapped_column(String(30), nullable=False, default="none")
    has_booking: Mapped[bool] = mapped_column(nullable=False, default=False)
    vendor_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    creator_email: Mapped[str | None] = mapped_column(String(180), nullable=True, index=True)
    created_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class SpotConfirmation(Base):
    __tablename__ = "spot_confirmations"
    __table_args__ = (UniqueConstraint("cart_id", "voter_email_hash", name="uq_spot_vote_cart_voter"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cart_id: Mapped[str] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"), index=True)
    voter_email: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    voter_email_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    created_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AdCampaign(Base):
    __tablename__ = "ads"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    owner_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    creator_email: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    creator_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    spot_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    spot_name: Mapped[str] = mapped_column(String(180), nullable=False)
    spot_area: Mapped[str] = mapped_column(String(180), nullable=False, default="Dhaka")
    block_size: Mapped[str] = mapped_column(String(10), nullable=False, default="1x1")
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="Discount / % Off")
    preset: Mapped[str] = mapped_column(String(40), nullable=False, default="fire")
    headline: Mapped[str] = mapped_column(String(200), nullable=False)
    subtext: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    highlight_tag: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    promo_code: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="PENDING_APPROVAL", index=True)
    submitted_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    approved_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=True)
    queued_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=True)


class AdSetting(Base):
    __tablename__ = "ad_settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(String(200), nullable=False, default="")


class Review(Base):
    __tablename__ = "reviews"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cart_id: Mapped[str] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"), index=True)
    author_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    author_name: Mapped[str] = mapped_column(String(100), nullable=False, default="Anonymous Foodie")
    overall: Mapped[float] = mapped_column(Float, nullable=False)
    hygiene: Mapped[float] = mapped_column(Float, nullable=False)
    comment: Mapped[str] = mapped_column(String(2000), nullable=False, default="")
    created_at: Mapped[Any] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=100)


class SendOTPPayload(BaseModel):
    email: EmailStr
    name: str = Field(default="", max_length=100)
    purpose: str = Field(default="signup", max_length=30)


class VerifyOTPPayload(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=100)


# Listing values end up in HTML attributes, so only well-formed ones are stored.
PhotoValue = Annotated[str, StringConstraints(pattern=
    r'^(https?://[^\s"<>`\\]+|data:image/(png|jpeg|jpg|gif|webp|avif|bmp|heic|heif);base64,[A-Za-z0-9+/]+={0,2})$')]


class CartPayload(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,100}$")
    name: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=4000)
    type: str = Field(default="Food Cart", max_length=40)
    cuisines: list[str] = Field(default_factory=list)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    address: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=60)
    price: str = Field(default="৳", pattern=r"^৳{1,4}$")
    photos: list[PhotoValue] = Field(default_factory=list)
    status: str = Field(default="open", max_length=20)
    rating: float = Field(default=0, ge=0, le=10)
    review_count: int = Field(default=0, ge=0)
    hygiene_rating: float | None = Field(default=None, ge=0, le=5)
    delivery: str = Field(default="none", max_length=30)
    has_booking: bool = False
    creator_email: str | None = Field(default=None, max_length=120)


class ReviewPayload(BaseModel):
    cart_id: str
    author_name: str = Field(default="Anonymous Foodie", max_length=100)
    overall: float = Field(ge=1, le=5)
    hygiene: float = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=2000)


class ConfirmPayload(BaseModel):
    email: EmailStr | None = None  # ignored: the vote is always attributed to the signed-in account


class AdPayload(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    spot_id: str | None = Field(default=None, max_length=100)
    spot_name: str = Field(min_length=1, max_length=180)
    spot_area: str = Field(default="Dhaka", max_length=180)
    block_size: str = Field(default="1x1", max_length=10)
    category: str = Field(default="Discount / % Off", max_length=80)
    preset: Literal["fire", "gold", "neon", "emerald", "crimson", "deshi"] = "fire"
    headline: str = Field(min_length=1, max_length=200)
    subtext: str = Field(default="", max_length=500)
    highlight_tag: str = Field(default="", max_length=60)
    promo_code: str = Field(default="", max_length=60)
    status: str = Field(default="PENDING_APPROVAL", max_length=30)
    approved_at: int | None = None
    queued_at: int | None = None
    expires_at: int | None = None


class AdActionPayload(BaseModel):
    action: str = Field(max_length=20)  # approve | reject | expire | promote


class AdSettingsPayload(BaseModel):
    auto_approve: bool


AD_LIMITS = {"2x2": 2, "2x1": 6, "1x2": 4, "1x1": 16}
AD_TTL = timedelta(hours=24)
ADMIN_EMAILS = {e.strip().casefold() for e in os.getenv("ADMIN_EMAILS", "").split(",") if e.strip()}


def normalized_email(email: str) -> str:
    return email.strip().casefold()


def email_digest(email: str | None) -> str | None:
    if not email:
        return None
    if len(EMAIL_HASH_SECRET) < 32:
        raise RuntimeError("EMAIL_HASH_SECRET must contain at least 32 characters")
    return hmac.new(EMAIL_HASH_SECRET.encode(), normalized_email(email).encode(), hashlib.sha256).hexdigest()


def otp_digest(email_hash: str, otp: str) -> str:
    return hmac.new(EMAIL_HASH_SECRET.encode(), f"otp:{email_hash}:{otp}".encode(), hashlib.sha256).hexdigest()


class RateLimiter:
    """Small in-process sliding-window limiter. Per worker process: put a shared limiter (reverse proxy / Redis) in front for multi-worker deployments."""

    def __init__(self) -> None:
        self.hits: dict[str, list[float]] = {}

    def allow(self, key: str, limit: int, window_seconds: float) -> bool:
        now = time.monotonic()
        recent = [t for t in self.hits.get(key, []) if now - t < window_seconds]
        allowed = len(recent) < limit
        if allowed:
            recent.append(now)
        self.hits[key] = recent
        if len(self.hits) > 20000:  # opportunistic cleanup
            self.hits = {k: v for k, v in self.hits.items() if v and now - v[-1] < 3600}
        return allowed


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def enforce_limit(key: str, limit: int, window_seconds: int) -> None:
    if not limiter.allow(key, limit, window_seconds):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests. Please wait a while and try again.", headers={"Retry-After": str(window_seconds)})


def confirmation_labels(rows: list[Any], viewer: User | None) -> list[str]:
    """Voter identities are never exposed. Others appear as opaque per-spot ids; the viewer sees their own email."""
    labels = []
    for row in rows:
        if viewer and viewer.email and row.voter_email_hash == viewer.email_hash:
            labels.append(normalized_email(viewer.email))
        else:
            labels.append("anon-" + hmac.new(EMAIL_HASH_SECRET.encode(), f"vote:{row.cart_id}:{row.voter_email_hash}".encode(), hashlib.sha256).hexdigest()[:12])
    return labels


def confirmation_rows(db: Session, cart_id: str) -> list[Any]:
    return list(db.scalars(select(SpotConfirmation).where(SpotConfirmation.cart_id == cart_id).order_by(SpotConfirmation.created_at)).all())


def token_for(user: User) -> str:
    return jwt.encode({"sub": user.email_hash, "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_TTL_HOURS)}, JWT_SECRET_KEY, algorithm="HS256")


def get_db():
    with SessionLocal() as db:
        yield db


def current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if not credentials or len(JWT_SECRET_KEY) < 32:
        raise HTTPException(401, "Please sign in")
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET_KEY, algorithms=["HS256"])
        user_id = payload.get("sub")
    except jwt.PyJWTError:
        raise HTTPException(401, "Session expired. Please sign in again.") from None
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(401, "Account not found")
    return user


def optional_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User | None:
    if not credentials or len(JWT_SECRET_KEY) < 32:
        return None
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET_KEY, algorithms=["HS256"])
        return db.get(User, payload.get("sub"))
    except jwt.PyJWTError:
        return None


def is_admin(user: User | None) -> bool:
    return bool(user and user.email and normalized_email(user.email) in ADMIN_EMAILS)


def require_admin(user: User = Depends(current_user)) -> User:
    if not is_admin(user):
        raise HTTPException(403, "Admin access required")
    return user


def get_auto_approve(db: Session) -> bool:
    row = db.get(AdSetting, "auto_approve")
    return bool(row and row.value == "1")


def place_ad(db: Session, ad: AdCampaign, now: datetime) -> None:
    """Make an approved ad LIVE if its size has room, otherwise queue it (FIFO)."""
    live = db.scalar(select(func.count()).select_from(AdCampaign).where(AdCampaign.status == "LIVE", AdCampaign.block_size == ad.block_size)) or 0
    ad.approved_at = now
    if live < AD_LIMITS.get(ad.block_size, 0):
        ad.status = "LIVE"
        ad.expires_at = now + AD_TTL
        ad.queued_at = None
    else:
        ad.status = "QUEUED"
        ad.queued_at = now
        ad.expires_at = None


def rotate_ads(db: Session) -> None:
    """Server-side expiry + FIFO promotion, so every visitor sees the same wall."""
    now = datetime.now(timezone.utc)
    expired = db.scalars(select(AdCampaign).where(AdCampaign.status == "LIVE", AdCampaign.expires_at.is_not(None), AdCampaign.expires_at <= now)).all()
    if not expired:
        return
    for ad in expired:
        ad.status = "EXPIRED"
    db.flush()
    for size in {a.block_size for a in expired}:
        free = AD_LIMITS.get(size, 0) - (db.scalar(select(func.count()).select_from(AdCampaign).where(AdCampaign.status == "LIVE", AdCampaign.block_size == size)) or 0)
        if free <= 0:
            continue
        waiting = db.scalars(select(AdCampaign).where(AdCampaign.status == "QUEUED", AdCampaign.block_size == size).order_by(AdCampaign.queued_at).limit(free)).all()
        for ad in waiting:
            ad.status = "LIVE"
            ad.approved_at = now
            ad.expires_at = now + AD_TTL
            ad.queued_at = None
    db.commit()


def cart_json(cart: Cart, user: User | None = None, confirmations: list[str] | None = None) -> dict[str, Any]:
    return {
        "id": cart.id, "name": cart.name, "description": cart.description, "type": cart.type,
        "cuisines": cart.cuisines, "lat": cart.lat, "lng": cart.lng, "address": cart.address,
        "phone": cart.phone, "price": cart.price, "photos": cart.photos, "status": cart.status,
        "rating": cart.rating, "review_count": cart.review_count, "hygiene_rating": cart.hygiene_rating,
        "delivery": cart.delivery, "has_booking": cart.has_booking,
        "confirmations": confirmations if confirmations is not None else [],
        "has_vendor": bool(cart.vendor_user_id), "is_mine": bool(user and cart.vendor_user_id == user.email_hash),
        "created_at": cart.created_at.isoformat() if cart.created_at else None,
        "updated_at": cart.updated_at.isoformat() if cart.updated_at else None,
    }


def ad_json(ad: AdCampaign) -> dict[str, Any]:
    def ms(dt: datetime | None) -> int | None:
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)

    return {
        "id": ad.id,
        "spotId": ad.spot_id,
        "spotName": ad.spot_name,
        "spotArea": ad.spot_area,
        "blockSize": ad.block_size,
        "category": ad.category,
        "preset": ad.preset,
        "headline": ad.headline,
        "subtext": ad.subtext,
        "highlightTag": ad.highlight_tag,
        "promoCode": ad.promo_code,
        "creatorEmail": ad.creator_email,
        "creatorName": ad.creator_name,
        "status": ad.status,
        "submittedAt": ms(ad.submitted_at),
        "approvedAt": ms(ad.approved_at),
        "queuedAt": ms(ad.queued_at),
        "expiresAt": ms(ad.expires_at),
    }


def review_json(review: Review) -> dict[str, Any]:
    return {"id": review.id, "cart_id": review.cart_id, "author_name": review.author_name,
            "overall": review.overall, "hygiene": review.hygiene, "comment": review.comment,
            "created_at": review.created_at.isoformat() if review.created_at else None}


def migrate_legacy_emails():
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as connection:
        user_columns = {row["name"] for row in connection.execute(text("SELECT column_name AS name FROM information_schema.columns WHERE table_name='users'" )).mappings()}
        cart_columns = {row["name"] for row in connection.execute(text("SELECT column_name AS name FROM information_schema.columns WHERE table_name='carts'" )).mappings()}
        review_columns = {row["name"] for row in connection.execute(text("SELECT column_name AS name FROM information_schema.columns WHERE table_name='reviews'" )).mappings()}
        otp_len = connection.execute(text("SELECT character_maximum_length FROM information_schema.columns WHERE table_name='email_otps' AND column_name='otp_code'")).scalar()
        if otp_len is not None and otp_len < 64:
            # OTPs used to be stored in plaintext (VARCHAR(6)). Pending codes are short-lived: drop them and widen the column for digests.
            connection.execute(text("DELETE FROM email_otps"))
            connection.execute(text("ALTER TABLE email_otps ALTER COLUMN otp_code TYPE VARCHAR(64)"))
        if "email" not in user_columns:
            connection.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(180)"))
        if "vendor_user_id" not in cart_columns:
            connection.execute(text("ALTER TABLE carts ADD COLUMN vendor_user_id VARCHAR(64)"))
        if "creator_email" not in cart_columns:
            connection.execute(text("ALTER TABLE carts ADD COLUMN creator_email VARCHAR(180)"))
        if "author_user_id" not in review_columns:
            connection.execute(text("ALTER TABLE reviews ADD COLUMN author_user_id VARCHAR(64)"))
        if "vendor_email" in cart_columns:
            rows = connection.execute(text("SELECT id, vendor_email FROM carts WHERE vendor_email IS NOT NULL")).all()
            for cart_id, email in rows:
                connection.execute(text("UPDATE carts SET vendor_user_id=:digest WHERE id=:id"), {"digest": email_digest(email), "id": cart_id})
            connection.execute(text("ALTER TABLE carts DROP COLUMN vendor_email"))
        if "author_email" in review_columns:
            rows = connection.execute(text("SELECT id, author_email FROM reviews WHERE author_email IS NOT NULL")).all()
            for review_id, email in rows:
                connection.execute(text("UPDATE reviews SET author_user_id=:digest WHERE id=:id"), {"digest": email_digest(email), "id": review_id})
            connection.execute(text("ALTER TABLE reviews DROP COLUMN author_email"))


def seed_database():
    for attempt in range(30):
        try:
            with engine.connect() as connection:
                connection.execute(select(1))
            break
        except OperationalError:
            if attempt == 29:
                raise
            time.sleep(1)
    Base.metadata.create_all(engine)
    migrate_legacy_emails()
    with SessionLocal() as db:
        path = ROOT / "data" / "spots.json"
        if not path.exists():
            return
        existing_carts = {c.id: c for c in db.scalars(select(Cart)).all()}
        for spot in json.loads(path.read_text(encoding="utf-8")):
            spot_id = str(spot["id"])
            if spot_id not in existing_carts:
                db.add(Cart(
                    id=spot_id,
                    name=spot.get("name", "Unnamed cart"),
                    description=spot.get("about", ""),
                    type=spot.get("type", "Food Cart"),
                    cuisines=spot.get("food", []),
                    lat=spot["lat"],
                    lng=spot["lng"],
                    address=spot.get("address", ""),
                    phone=spot.get("phone", ""),
                    price=spot.get("price", "৳"),
                    photos=spot.get("photos", []),
                    status=spot.get("status", "open"),
                    rating=spot.get("rating", 0),
                    review_count=spot.get("reviews", 0),
                    hygiene_rating=spot.get("hygiene"),
                    delivery=spot.get("delivery", "none"),
                    has_booking=spot.get("hasBooking", False),
                ))
            else:
                c = existing_carts[spot_id]
                if not c.vendor_user_id:
                    c.name = spot.get("name", c.name)
                    c.description = spot.get("about", c.description)
                    c.type = spot.get("type", c.type)
                    c.cuisines = spot.get("food", c.cuisines)
                    c.lat = spot.get("lat", c.lat)
                    c.lng = spot.get("lng", c.lng)
                    c.address = spot.get("address", c.address)
                    c.phone = spot.get("phone", c.phone)
                    c.price = spot.get("price", c.price)
                    c.photos = spot.get("photos", c.photos)
                    c.rating = spot.get("rating", c.rating)
                    c.review_count = spot.get("reviews", c.review_count)
                    c.hygiene_rating = spot.get("hygiene", c.hygiene_rating)
                    c.has_booking = spot.get("hasBooking", c.has_booking)
        db.commit()

        # Seed sample reviews if empty
        if not db.scalar(select(func.count()).select_from(Review)):
            sample_reviews = [
                ("s1", "Tanvir Ahmed", 5.0, 5.0, "Sultan's Dine mutton kacchi is unmatched in Dhaka! Meat was melting off the bone, aromatic rice and the borhani was chilled and thick."),
                ("s1", "Farhana Islam", 4.5, 4.5, "Best wedding style kacchi in town. Great hygiene and polite staff."),
                ("s3", "Sabbir Hossain", 5.0, 4.0, "Star Kabab's mutton leg roast and fresh butter naan is pure comfort food. Always a pleasure visiting here."),
                ("s4", "Nafis Fuad", 4.5, 5.0, "Takeout's Beef Cheese Delight is still the standard for gourmet burgers in Dhaka. Super juicy patty!"),
                ("s10", "Ayesha Siddiqua", 5.0, 5.0, "Peri-Peri chicken at Nando's was full of flavor and the place is spotless!"),
                ("s23", "Rakibul Hasan", 5.0, 4.0, "Haji Biryani is an emotion. Mustard oil tehari with fresh green chilies in Nazira Bazar."),
                ("s25", "Mahmudul Haque", 5.0, 4.5, "Beauty Lassi and royal faluda are legendary since 1922. A must-visit in Old Dhaka!"),
                ("s30", "Zubair Rahman", 4.5, 4.0, "Star Kabab Uttara is our family go-to for weekend dinner. Delicious seekh kababs."),
                ("s40", "Kamrul Islam", 5.0, 4.0, "Neel Pori duck curry at 300 feet is bursting with chui jhal flavors. Great open-air highway experience.")
            ]
            for cid, author, overall, hygiene, comment in sample_reviews:
                db.add(Review(cart_id=cid, author_name=author, overall=overall, hygiene=hygiene, comment=comment))
            db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    if len(JWT_SECRET_KEY) < 32 or len(EMAIL_HASH_SECRET) < 32:
        raise RuntimeError("Set JWT_SECRET_KEY and EMAIL_HASH_SECRET to random values of at least 32 characters in .env")
    if JWT_SECRET_KEY.startswith("CHANGE_ME") or EMAIL_HASH_SECRET.startswith("CHANGE_ME"):
        raise RuntimeError("Replace the CHANGE_ME placeholder secrets in .env with real random values")
    if JWT_SECRET_KEY == EMAIL_HASH_SECRET:
        raise RuntimeError("JWT_SECRET_KEY and EMAIL_HASH_SECRET must be different values")
    seed_database()
    yield


app = FastAPI(title="খাlLaas API", version="1.0.0", docs_url="/api/docs", redoc_url="/api/redoc", openapi_url="/api/openapi.json", lifespan=lifespan)


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(ROOT / "index.html", headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


@app.get("/admin", include_in_schema=False)
def admin():
    return FileResponse(ROOT / "index.html", headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


@app.get("/manifest.json", include_in_schema=False)
def manifest():
    return FileResponse(ROOT / "manifest.json", headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


@app.get("/sw.js", include_in_schema=False)
def service_worker():
    return FileResponse(ROOT / "sw.js", media_type="application/javascript", headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    db.execute(select(1))
    return {"status": "ok", "database": "postgresql"}


@app.post("/api/auth/send-otp")
def send_otp(payload: SendOTPPayload, request: Request, background: BackgroundTasks, db: Session = Depends(get_db)):
    norm_email = normalized_email(str(payload.email))
    digest = email_digest(norm_email)

    # Anti email-bombing: per IP, per address, and a 60s cooldown per address.
    enforce_limit(f"otp-ip:{client_ip(request)}", 10, 3600)
    enforce_limit(f"otp-email:{digest}", 5, 3600)
    enforce_limit(f"otp-cooldown:{digest}", 1, 60)

    # Identical response whether or not the address is already registered (no account enumeration).
    # For an existing account no code is created or sent; the user is expected to sign in instead.
    response = {"status": "ok", "message": "If this address can be registered, a verification code has been sent.", "email": norm_email}
    if db.get(User, digest):
        return response

    otp = f"{secrets.randbelow(1000000):06d}"
    expires = datetime.now(timezone.utc) + timedelta(minutes=10)
    record = db.get(EmailOTP, digest)
    if record:
        record.email = norm_email
        record.otp_code = otp_digest(digest, otp)
        record.expires_at = expires
        record.attempts = 0
    else:
        db.add(EmailOTP(email_hash=digest, email=norm_email, otp_code=otp_digest(digest, otp), expires_at=expires, attempts=0))
    db.commit()

    background.add_task(send_otp_email, norm_email, otp, payload.name)  # same latency for every address
    if DEV_EXPOSE_OTP:
        response["dev_otp"] = otp
    return response


@app.post("/api/auth/verify-otp")
def verify_otp(payload: VerifyOTPPayload, request: Request, db: Session = Depends(get_db)):
    norm_email = normalized_email(str(payload.email))
    digest = email_digest(norm_email)
    enforce_limit(f"verify-ip:{client_ip(request)}", 30, 900)

    record = db.get(EmailOTP, digest)
    if not record or db.get(User, digest):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No verification request found for this email. Please request a new OTP.")

    record_expires = record.expires_at
    if record_expires.tzinfo is None:
        record_expires = record_expires.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > record_expires:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Verification code has expired. Please request a new OTP.")

    if record.attempts >= 5:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Please request a new OTP.")

    if not hmac.compare_digest(record.otp_code, otp_digest(digest, payload.otp.strip())):
        record.attempts += 1
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Invalid verification code. {max(0, 5 - record.attempts)} attempt(s) remaining.")

    # Verified: the code is single-use and can only ever create a NEW account (never reset an existing one).
    db.delete(record)
    user = User(
        email_hash=digest,
        email=norm_email,
        password_hash=password_hasher.hash(payload.password),
        name=payload.name.strip() or norm_email.split("@")[0],
    )
    db.add(user)
    db.commit()
    return {"access_token": token_for(user), "token_type": "bearer", "name": user.name, "email": norm_email, "verified": True}


@app.post("/api/auth/signup")
def signup(_: Credentials):
    # Direct signup would bypass email verification entirely.
    raise HTTPException(status.HTTP_410_GONE, "Sign-up requires email verification. Use /api/auth/send-otp and /api/auth/verify-otp.")


@app.post("/api/auth/login")
def login(payload: Credentials, request: Request, db: Session = Depends(get_db)):
    norm_email = normalized_email(str(payload.email))
    enforce_limit(f"login-ip:{client_ip(request)}", 30, 900)
    enforce_limit(f"login-email:{email_digest(norm_email)}", 10, 900)
    user = db.get(User, email_digest(norm_email))
    if not user or not password_hasher.verify(payload.password, user.password_hash):
        raise HTTPException(401, "Email or password is incorrect")
    if not user.email:
        user.email = norm_email
        db.commit()
    return {"access_token": token_for(user), "token_type": "bearer", "name": user.name, "email": norm_email}


@app.get("/api/carts")
def list_carts(db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    carts = db.scalars(select(Cart).order_by(Cart.created_at, Cart.id)).all()
    by_cart: dict[str, list[Any]] = {}
    for row in db.scalars(select(SpotConfirmation).order_by(SpotConfirmation.created_at)).all():
        by_cart.setdefault(row.cart_id, []).append(row)
    return [cart_json(cart, user, confirmation_labels(by_cart.get(cart.id, []), user)) for cart in carts]


@app.put("/api/carts/{cart_id}")
def save_cart(cart_id: str, payload: CartPayload, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if cart_id != payload.id:
        raise HTTPException(400, "Path id must match cart id")
    cart = db.get(Cart, cart_id)
    data = payload.model_dump(exclude={"creator_email"})
    # Identity always comes from the signed-in account, never from a client-supplied email.
    norm_creator = normalized_email(user.email) if user.email else None

    if cart is None:
        cart = Cart(**data, vendor_user_id=user.email_hash, creator_email=norm_creator)
        db.add(cart)
        db.flush()
        if norm_creator and not db.scalar(select(SpotConfirmation).where(SpotConfirmation.cart_id == cart_id, SpotConfirmation.voter_email_hash == user.email_hash)):
            db.add(SpotConfirmation(cart_id=cart_id, voter_email=norm_creator, voter_email_hash=user.email_hash))
    else:
        if cart.vendor_user_id != user.email_hash and not (cart.vendor_user_id is None and is_admin(user)):
            raise HTTPException(403, "Only the cart owner can update it")
        # Ratings are derived server-side from reviews and must not be set by clients.
        for key, value in data.items():
            if key in {"rating", "review_count", "hygiene_rating"}:
                continue
            setattr(cart, key, value)
        if norm_creator and not cart.creator_email:
            cart.creator_email = norm_creator
    db.commit()
    db.refresh(cart)
    return cart_json(cart, user, confirmation_labels(confirmation_rows(db, cart_id), user))


@app.post("/api/carts/{cart_id}/confirm")
def confirm_cart(cart_id: str, _payload: ConfirmPayload | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Cart, cart_id):
        raise HTTPException(404, "Spot not found")
    # The vote belongs to the signed-in account; any email in the body is ignored.
    if not db.scalar(select(SpotConfirmation).where(SpotConfirmation.cart_id == cart_id, SpotConfirmation.voter_email_hash == user.email_hash)):
        db.add(SpotConfirmation(cart_id=cart_id, voter_email=normalized_email(user.email or ""), voter_email_hash=user.email_hash))
        db.commit()
    rows = confirmation_rows(db, cart_id)
    return {"cart_id": cart_id, "confirmations": confirmation_labels(rows, user), "count": len(rows)}


@app.delete("/api/carts/{cart_id}/confirm")
def unconfirm_cart(cart_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Cart, cart_id):
        raise HTTPException(404, "Spot not found")
    existing = db.scalar(select(SpotConfirmation).where(SpotConfirmation.cart_id == cart_id, SpotConfirmation.voter_email_hash == user.email_hash))
    if existing:
        db.delete(existing)
        db.commit()
    rows = confirmation_rows(db, cart_id)
    return {"cart_id": cart_id, "confirmations": confirmation_labels(rows, user), "count": len(rows)}


@app.get("/api/contributors/summary")
def contributor_summary(email: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # Only your own activity (admins may look up anyone). The optional email is kept for client compatibility.
    own = normalized_email(user.email) if user.email else ""
    norm_email = normalized_email(email) if email else own
    if norm_email != own and not is_admin(user):
        raise HTTPException(403, "You can only view your own contributions")
    digest = email_digest(norm_email) if norm_email else user.email_hash
    added_carts = db.scalars(
        select(Cart).where((Cart.creator_email == norm_email) | (Cart.vendor_user_id == digest)).order_by(Cart.created_at.desc())
    ).all()
    voted_rows = db.execute(
        select(SpotConfirmation, Cart.name)
        .join(Cart, Cart.id == SpotConfirmation.cart_id)
        .where((SpotConfirmation.voter_email == norm_email) | (SpotConfirmation.voter_email_hash == digest))
        .order_by(SpotConfirmation.created_at.desc())
    ).all()
    ads_run = db.scalars(
        select(AdCampaign).where((AdCampaign.creator_email == norm_email) | (AdCampaign.owner_user_id == digest)).order_by(AdCampaign.submitted_at.desc())
    ).all()
    return {
        "email": norm_email,
        "spots_added_count": len(added_carts),
        "spots_added": [{"id": c.id, "name": c.name, "type": c.type, "address": c.address, "created_at": c.created_at.isoformat() if c.created_at else None} for c in added_carts],
        "votes_given_count": len(voted_rows),
        "votes_given": [{"cart_id": vote.cart_id, "name": spot_name, "voted_at": vote.created_at.isoformat() if vote.created_at else None} for vote, spot_name in voted_rows],
        "ads_count": len(ads_run),
        "ads": [ad_json(a) for a in ads_run],
    }


@app.get("/api/ads")
def list_ads(user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    rotate_ads(db)
    admin = is_admin(user)
    queue_counts = {size: 0 for size in AD_LIMITS}
    for size, count in db.execute(select(AdCampaign.block_size, func.count()).where(AdCampaign.status == "QUEUED").group_by(AdCampaign.block_size)).all():
        queue_counts[size] = count
    statuses = ["LIVE", "QUEUED", "PENDING_APPROVAL"] if admin else ["LIVE"]
    rows = db.scalars(select(AdCampaign).where(AdCampaign.status.in_(statuses)).order_by(AdCampaign.submitted_at.desc())).all()
    creators: list[dict[str, Any]] = []
    if admin:
        creators_map: dict[str, dict[str, Any]] = {}
        for ad in rows:
            c = creators_map.setdefault(ad.creator_email, {"email": ad.creator_email, "name": ad.creator_name or ad.creator_email.split("@")[0], "total_ads": 0, "live_ads": 0, "queued_ads": 0, "pending_ads": 0})
            c["total_ads"] += 1
            key = {"LIVE": "live_ads", "QUEUED": "queued_ads", "PENDING_APPROVAL": "pending_ads"}.get(ad.status)
            if key:
                c[key] += 1
        creators = sorted(creators_map.values(), key=lambda x: x["total_ads"], reverse=True)
    public_rows = [ad_json(a) for a in rows]
    if not admin:
        for item in public_rows:
            item.pop("creatorEmail", None)
            item.pop("creatorName", None)
    return {"ads": public_rows, "creators": creators, "queueCounts": queue_counts, "autoApprove": get_auto_approve(db), "isAdmin": admin}


@app.get("/api/ads/my")
def list_my_ads(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rotate_ads(db)
    rows = db.scalars(select(AdCampaign).where(AdCampaign.owner_user_id == user.email_hash).order_by(AdCampaign.submitted_at.desc())).all()
    items = []
    for ad in rows:
        item = ad_json(ad)
        if ad.status == "QUEUED":
            item["queuePosition"] = (db.scalar(select(func.count()).select_from(AdCampaign).where(AdCampaign.status == "QUEUED", AdCampaign.block_size == ad.block_size, AdCampaign.queued_at <= ad.queued_at)) or 1)
        items.append(item)
    return {"count": len(items), "ads": items}


@app.post("/api/ads", status_code=status.HTTP_201_CREATED)
def create_ad(payload: AdPayload, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if payload.block_size not in AD_LIMITS:
        raise HTTPException(422, "Unknown block size")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", payload.id):
        raise HTTPException(422, "Invalid ad id")
    if db.get(AdCampaign, payload.id):
        raise HTTPException(409, "Ad already exists")
    open_count = db.scalar(select(func.count()).select_from(AdCampaign).where(AdCampaign.owner_user_id == user.email_hash, AdCampaign.status.in_(["PENDING_APPROVAL", "QUEUED", "LIVE"]))) or 0
    if open_count >= 5:
        raise HTTPException(429, "You already have 5 active or pending ads. Wait for one to expire.")

    rotate_ads(db)
    creator_email = user.email or f"{user.name}@khalaas.user"
    ad = AdCampaign(
        id=payload.id,
        owner_user_id=user.email_hash,
        creator_email=creator_email,
        creator_name=user.name,
        spot_id=payload.spot_id,
        spot_name=payload.spot_name.strip(),
        spot_area=payload.spot_area.strip() or "Dhaka",
        block_size=payload.block_size,
        category=payload.category,
        preset=payload.preset,
        headline=payload.headline.strip(),
        subtext=payload.subtext.strip(),
        highlight_tag=payload.highlight_tag.strip(),
        promo_code=payload.promo_code.strip().upper(),
        status="PENDING_APPROVAL",  # the client never decides its own status
    )
    db.add(ad)
    if get_auto_approve(db):
        place_ad(db, ad, datetime.now(timezone.utc))
    db.commit()
    db.refresh(ad)
    return ad_json(ad)


@app.put("/api/ads/settings")
def update_ad_settings(payload: AdSettingsPayload, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(AdSetting, "auto_approve")
    if row is None:
        row = AdSetting(key="auto_approve", value="")
        db.add(row)
    row.value = "1" if payload.auto_approve else "0"
    db.commit()
    return {"autoApprove": payload.auto_approve}


@app.post("/api/ads/{ad_id}/action")
def ad_action(ad_id: str, payload: AdActionPayload, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    ad = db.get(AdCampaign, ad_id)
    if not ad:
        raise HTTPException(404, "Ad not found")
    now = datetime.now(timezone.utc)
    action = payload.action
    if action == "approve" and ad.status == "PENDING_APPROVAL":
        place_ad(db, ad, now)
    elif action == "reject" and ad.status == "PENDING_APPROVAL":
        ad.status = "REJECTED"
    elif action == "promote" and ad.status == "QUEUED":
        ad.status = "LIVE"
        ad.approved_at = now
        ad.queued_at = None
        ad.expires_at = now + AD_TTL
    elif action == "expire" and ad.status == "LIVE":
        ad.expires_at = now
        db.commit()
        rotate_ads(db)
        db.refresh(ad)
        return ad_json(ad)
    elif action == "remove" and ad.status == "QUEUED":
        ad.status = "REMOVED"
        ad.queued_at = None
    else:
        raise HTTPException(409, f"Cannot {action} an ad that is {ad.status}")
    db.commit()
    db.refresh(ad)
    return ad_json(ad)


@app.delete("/api/ads/{ad_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ad(ad_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ad = db.get(AdCampaign, ad_id)
    if not ad:
        raise HTTPException(404, "Ad not found")
    if not is_admin(user) and ad.owner_user_id != user.email_hash:
        raise HTTPException(403, "Not allowed")
    db.delete(ad)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.delete("/api/carts/{cart_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cart(cart_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cart = db.get(Cart, cart_id)
    if cart is None:
        raise HTTPException(404, "Cart not found")
    if cart.vendor_user_id != user.email_hash:
        raise HTTPException(403, "Only the cart owner can delete it")
    db.delete(cart)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/carts/{cart_id}/reviews")
def list_reviews(cart_id: str, db: Session = Depends(get_db)):
    if not db.get(Cart, cart_id):
        raise HTTPException(404, "Cart not found")
    rows = db.scalars(select(Review).where(Review.cart_id == cart_id).order_by(Review.created_at.desc()).limit(60)).all()
    return [review_json(review) for review in rows]


@app.post("/api/carts/{cart_id}/reviews", status_code=status.HTTP_201_CREATED)
def add_review(cart_id: str, payload: ReviewPayload, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    if cart_id != payload.cart_id:
        raise HTTPException(400, "Path id must match review cart id")
    cart = db.get(Cart, cart_id)
    if not cart:
        raise HTTPException(404, "Cart not found")
    review = Review(cart_id=cart_id, author_user_id=user.email_hash if user else None, **payload.model_dump(exclude={"cart_id"}))
    old_count = cart.review_count
    cart.rating = round((cart.rating * old_count + payload.overall * 2) / (old_count + 1), 1)
    cart.review_count = old_count + 1
    cart.hygiene_rating = round(((cart.hygiene_rating or 0) * old_count + payload.hygiene) / (old_count + 1), 1)
    db.add(review)
    db.commit()
    db.refresh(review)
    return review_json(review)


app.mount("/assets", StaticFiles(directory=ROOT / "assets"), name="assets")
app.mount("/data", StaticFiles(directory=ROOT / "data"), name="data")
