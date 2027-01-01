from __future__ import annotations

import csv
import hashlib
import io
import re
import secrets
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db, require_roles
from app.core.enums import UserRole
from app.core.rate_limit import InMemoryRateLimiter, client_ip
from app.database.scoping import active_pump_id
from app.models.lucky_draw import (
    DrawCampaign,
    DrawEntry,
    DrawExcludedPhone,
    DrawPrize,
    DrawWinner,
)
from app.models.day_closing import DayClosing
from app.models.pump import Pump
from app.models.user import User
from app.services.pump_setting_service import PumpSettingService
from app.services.storage_service import StorageService

router = APIRouter(prefix="/lucky-draw", tags=["Lucky Draw"])

IST = timezone(timedelta(hours=5, minutes=30))
storage_service = StorageService()
_setting_service = PumpSettingService()
_PRIZE_PRESETS_KEY = "lucky_draw_prize_presets"

_ALLOWED_PHOTO_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
_ALLOWED_PHOTO_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
_MAX_WINNER_PHOTO_BYTES = 10 * 1024 * 1024  # 10 MB


def _winner_photo_url(raw: str | None) -> str | None:
    return storage_service.get_presigned_url(raw) if raw else None


def _delete_local_storage_file(raw: str | None) -> None:
    if not raw or raw.startswith("http://") or raw.startswith("https://"):
        return
    if "/" not in raw and "\\" not in raw:
        return  # R2 object key, not a local path
    try:
        storage_root = Path("storage").resolve()
        candidate = Path(raw).resolve()
        if candidate.is_relative_to(storage_root) and candidate.is_file():
            candidate.unlink(missing_ok=True)
    except Exception:
        pass

_lookup_limiter = InMemoryRateLimiter(max_hits=20, window_sec=60.0)
_lookup_hits = _lookup_limiter._hits  # alias for existing test cleanup


def _check_lookup_rate_limit(request: Request) -> None:
    _lookup_limiter.check(
        client_ip(request),
        detail="Too many requests. Please wait a minute and try again.",
    )


def normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid 10-digit Indian mobile number.",
        )
    return digits


def mask_phone(phone: str) -> str:
    return f"******{phone[-4:]}" if len(phone) >= 4 else "******"


def format_coupon(num: int) -> str:
    return f"C-{num:04d}"


def format_range(start_no: int, end_no: int) -> str:
    if start_no == end_no:
        return format_coupon(start_no)
    return f"{format_coupon(start_no)}–{format_coupon(end_no)}"


def _slugify(text: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (text or "lucky-draw").lower()).strip("-")
    return base[:60] or "lucky-draw"


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _iso_utc(dt: datetime | None) -> str | None:
    utc = _as_utc(dt)
    return utc.isoformat() if utc is not None else None


def _ist_day_bounds_utc() -> tuple[datetime, datetime]:
    now_ist = datetime.now(IST)
    start_ist = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    end_ist = start_ist + timedelta(days=1)
    return start_ist.astimezone(timezone.utc), end_ist.astimezone(timezone.utc)


def _require_pump_id() -> int:
    pid = active_pump_id.get()
    if not pid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active pump is required. Please select a filling station.",
        )
    return pid


def _compute_pool_hash(entries: list[DrawEntry], excluded: set[str]) -> str:
    payload = "|".join(
        f"{e.id}:{e.phone}:{e.start_no}:{e.end_no}"
        for e in sorted(entries, key=lambda x: (x.start_no, x.id))
        if not e.voided and e.phone not in excluded
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _eligible_totals(
    db: Session, campaign_id: int
) -> tuple[list[DrawEntry], set[str], int, int]:
    excluded = set(
        db.scalars(
            select(DrawExcludedPhone.phone).where(
                DrawExcludedPhone.campaign_id == campaign_id
            )
        ).all()
    )
    entries = list(
        db.scalars(
            select(DrawEntry)
            .where(
                DrawEntry.campaign_id == campaign_id,
                DrawEntry.voided.is_(False),
            )
            .order_by(DrawEntry.start_no.asc(), DrawEntry.id.asc())
        ).all()
    )
    eligible = [e for e in entries if e.phone not in excluded]
    total_coupons = sum(e.coupon_count for e in eligible)
    return eligible, excluded, len(eligible), total_coupons


def _campaign_to_dict(c: DrawCampaign) -> dict:
    return {
        "uuid": c.uuid,
        "name": c.name,
        "slug": c.slug,
        "status": c.status,
        "start_at": _iso_utc(c.start_at),
        "entry_cutoff_at": _iso_utc(c.entry_cutoff_at),
        "draw_at": _iso_utc(c.draw_at),
        "drawn_at": _iso_utc(c.drawn_at),
        "petrol_per_coupon": float(c.petrol_per_coupon),
        "diesel_per_coupon": float(c.diesel_per_coupon),
        "petrol_rate_per_litre": float(c.petrol_rate_per_litre),
        "diesel_rate_per_litre": float(c.diesel_rate_per_litre),
        "daily_fill_cap_per_phone": c.daily_fill_cap_per_phone,
        "whatsapp_channel_url": c.whatsapp_channel_url,
        "rules_text": c.rules_text,
        "pool_hash": c.pool_hash,
        "public_url": f"/public/draw/{c.slug}",
        "created_at": _iso_utc(c.created_at),
    }


def _get_campaign_by_uuid_or_404(db: Session, campaign_uuid: str) -> DrawCampaign:
    campaign = db.scalar(
        select(DrawCampaign).where(DrawCampaign.uuid == campaign_uuid)
    )
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Campaign not found.",
        )
    return campaign


def _get_active_campaign_for_pump(db: Session) -> DrawCampaign | None:
    return db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.status == "active")
        .order_by(DrawCampaign.id.desc())
        .limit(1)
    ) or db.scalar(
        select(DrawCampaign).order_by(DrawCampaign.id.desc()).limit(1)
    )


def _phone_coupon_summary(db: Session, campaign_id: int, phone: str) -> tuple[int, list[str], str | None]:
    entries = list(
        db.scalars(
            select(DrawEntry)
            .where(
                DrawEntry.campaign_id == campaign_id,
                DrawEntry.phone == phone,
                DrawEntry.voided.is_(False),
            )
            .order_by(DrawEntry.start_no.asc())
        ).all()
    )
    total = sum(e.coupon_count for e in entries)
    ranges = [format_range(e.start_no, e.end_no) for e in entries]
    latest_name = next((e.name for e in reversed(entries) if e.name), None)
    return total, ranges, latest_name


def _resolve_public_campaign(db: Session, slug: str | None) -> DrawCampaign | None:
    if slug:
        return db.scalar(select(DrawCampaign).where(DrawCampaign.slug == slug))
    return db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.status.in_(["active", "frozen", "review"]))
        .order_by(DrawCampaign.id.desc())
        .limit(1)
    ) or db.scalar(select(DrawCampaign).order_by(DrawCampaign.id.desc()).limit(1))


def _pick_weighted_coupon(entries: list[DrawEntry]) -> tuple[DrawEntry, int] | None:
    """Pick 1 coupon uniformly at random across weighted fill-range entries."""
    total = sum(e.coupon_count for e in entries)
    if total <= 0:
        return None
    pick = secrets.randbelow(total)
    acc = 0
    for e in entries:
        if pick < acc + e.coupon_count:
            return e, e.start_no + (pick - acc)
        acc += e.coupon_count
    return None


# ─── Schemas ──────────────────────────────────────────────────────────────────


class PublicLookupInput(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    slug: str | None = None


class CreateEntryInput(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    name: str | None = Field(None, max_length=100)
    vehicle_no: str | None = Field(None, max_length=20)
    fuel_type: Literal["PETROL", "DIESEL"]
    amount: Decimal | None = Field(None, gt=0)
    litres: Decimal | None = Field(None, gt=0)
    rate_per_litre: Decimal | None = Field(None, gt=0)
    campaign_uuid: str | None = None


def _validate_http_url(val: str | None) -> str | None:
    if val is None:
        return None
    cleaned = val.strip()
    if not cleaned:
        return None
    if not re.match(r"^https?://", cleaned, re.IGNORECASE):
        raise ValueError("URL must start with https:// or http://.")
    return cleaned


class CampaignCreateInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    slug: str | None = Field(None, max_length=80)
    start_at: datetime | None = None
    entry_cutoff_at: datetime | None = None
    draw_at: datetime | None = None
    petrol_per_coupon: Decimal = Field(default=Decimal("200.00"), gt=0)
    diesel_per_coupon: Decimal = Field(default=Decimal("1000.00"), gt=0)
    petrol_rate_per_litre: Decimal = Field(default=Decimal("100.00"), gt=0)
    diesel_rate_per_litre: Decimal = Field(default=Decimal("90.00"), gt=0)
    daily_fill_cap_per_phone: int = Field(default=0, ge=0, le=50)
    whatsapp_channel_url: str | None = Field(None, max_length=500)
    rules_text: str | None = None

    @field_validator("whatsapp_channel_url")
    @classmethod
    def _check_whatsapp_url(cls, v: str | None) -> str | None:
        return _validate_http_url(v)


class CampaignUpdateInput(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=120)
    start_at: datetime | None = None
    entry_cutoff_at: datetime | None = None
    draw_at: datetime | None = None
    petrol_per_coupon: Decimal | None = Field(None, gt=0)
    diesel_per_coupon: Decimal | None = Field(None, gt=0)
    petrol_rate_per_litre: Decimal | None = Field(None, gt=0)
    diesel_rate_per_litre: Decimal | None = Field(None, gt=0)
    daily_fill_cap_per_phone: int | None = Field(None, ge=0, le=50)
    whatsapp_channel_url: str | None = Field(None, max_length=500)
    rules_text: str | None = None
    status: Literal["active", "frozen"] | None = None

    @field_validator("whatsapp_channel_url")
    @classmethod
    def _check_whatsapp_url(cls, v: str | None) -> str | None:
        return _validate_http_url(v)


class PrizeInput(BaseModel):
    rank: int = Field(..., ge=1, le=500)
    title: str = Field(..., min_length=1, max_length=120)
    value: Decimal = Field(default=Decimal("0.00"), ge=0)
    draw_order: int | None = Field(None, ge=1, le=500)


class PrizePresetInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    prizes: list[PrizeInput] = Field(..., min_length=1, max_length=200)


class ApplyPrizesInput(BaseModel):
    prizes: list[PrizeInput] = Field(..., min_length=1, max_length=200)
    replace: bool = False


class ExclusionInput(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    label: str | None = Field(None, max_length=100)


class VoidEntryInput(BaseModel):
    reason: str = Field(..., min_length=2, max_length=255)


class WinnerClaimUpdateInput(BaseModel):
    claim_status: Literal["pending", "verified", "claimed"]
    claim_notes: str | None = Field(None, max_length=255)


class WinnerRerollInput(BaseModel):
    reason: str | None = Field(None, max_length=255)


# ─── PUBLIC Endpoints (No auth, no pump header required) ─────────────────────


@router.get("/public/current")
def get_public_campaign(
    slug: str | None = Query(None),
    db: Session = Depends(get_db),
):
    campaign = _resolve_public_campaign(db, slug)
    if not campaign:
        return {"campaign": None}

    _eligible, _excluded, total_entries, total_coupons = _eligible_totals(db, campaign.id)
    pump = db.scalar(select(Pump).where(Pump.id == campaign.pump_id))
    prizes = list(
        db.scalars(
            select(DrawPrize)
            .where(DrawPrize.campaign_id == campaign.id)
            .order_by(DrawPrize.draw_order.asc(), DrawPrize.rank.asc())
        ).all()
    )
    # Only expose winners & final pool hash publicly once the owner finalizes.
    is_published = campaign.status == "completed"
    winners = (
        list(
            db.scalars(
                select(DrawWinner)
                .where(DrawWinner.campaign_id == campaign.id)
                .order_by(DrawWinner.drawn_at.asc(), DrawWinner.id.asc())
            ).all()
        )
        if is_published
        else []
    )
    prize_map = {p.id: p for p in prizes}
    winners.sort(
        key=lambda w: (
            prize_map[w.prize_id].draw_order if w.prize_id in prize_map else 9999,
            prize_map[w.prize_id].rank if w.prize_id in prize_map else 9999,
            w.id,
        )
    )

    return {
        "campaign": {
            "name": campaign.name,
            "pump_name": pump.name if pump else None,
            "slug": campaign.slug,
            "status": campaign.status,
            "start_at": _iso_utc(campaign.start_at),
            "entry_cutoff_at": _iso_utc(campaign.entry_cutoff_at),
            "draw_at": _iso_utc(campaign.draw_at),
            "drawn_at": _iso_utc(campaign.drawn_at) if is_published else None,
            "petrol_per_coupon": float(campaign.petrol_per_coupon),
            "diesel_per_coupon": float(campaign.diesel_per_coupon),
            "daily_fill_cap_per_phone": campaign.daily_fill_cap_per_phone,
            "whatsapp_channel_url": campaign.whatsapp_channel_url,
            "rules_text": campaign.rules_text,
            "pool_hash": campaign.pool_hash if campaign.status in ("frozen", "completed") else None,
            "total_entries": total_entries,
            "total_coupons": total_coupons,
            "coupon_min": min((e.start_no for e in _eligible), default=None),
            "coupon_max": max((e.end_no for e in _eligible), default=None),
        },
        "prizes": [
            {
                "uuid": p.uuid,
                "rank": p.rank,
                "title": p.title,
                "value": float(p.value),
                "draw_order": p.draw_order,
            }
            for p in prizes
        ],
        # Masked only: no full phone numbers, no names on public endpoints.
        "winners": [
            {
                "prize_uuid": prize_map[w.prize_id].uuid if w.prize_id in prize_map else None,
                "rank": prize_map[w.prize_id].rank if w.prize_id in prize_map else None,
                "prize_title": prize_map[w.prize_id].title if w.prize_id in prize_map else "Prize",
                "winning_coupon": format_coupon(w.winning_coupon_no),
                "masked_phone": mask_phone(w.phone),
                "photo_url": _winner_photo_url(w.photo_url),
                "drawn_at": _iso_utc(w.drawn_at),
            }
            for w in winners
        ],
    }


@router.get("/public/history")
def get_public_history(
    slug: str | None = Query(None),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    current = _resolve_public_campaign(db, slug)
    if current is None:
        return {"draws": []}
    stmt = (
        select(DrawCampaign)
        .where(
            DrawCampaign.status == "completed",
            DrawCampaign.pump_id == current.pump_id,
        )
        .order_by(DrawCampaign.drawn_at.desc(), DrawCampaign.id.desc())
        .limit(limit)
    )

    completed = list(db.scalars(stmt).all())
    if not completed:
        return {"draws": []}

    pump_ids = {c.pump_id for c in completed}
    pump_map = {
        p.id: p.name
        for p in db.scalars(select(Pump).where(Pump.id.in_(pump_ids))).all()
    }
    campaign_ids = [c.id for c in completed]
    prizes_by_camp: dict[int, dict[int, DrawPrize]] = defaultdict(dict)
    for p in db.scalars(select(DrawPrize).where(DrawPrize.campaign_id.in_(campaign_ids))).all():
        prizes_by_camp[p.campaign_id][p.id] = p

    winners_by_camp: dict[int, list[DrawWinner]] = defaultdict(list)
    for w in db.scalars(
        select(DrawWinner)
        .where(DrawWinner.campaign_id.in_(campaign_ids))
        .order_by(DrawWinner.drawn_at.asc(), DrawWinner.id.asc())
    ).all():
        winners_by_camp[w.campaign_id].append(w)

    draws = []
    for c in completed:
        _elig, _excl, _entry_count, total_coupons = _eligible_totals(db, c.id)
        p_map = prizes_by_camp.get(c.id, {})
        camp_winners = sorted(
            winners_by_camp.get(c.id, []),
            key=lambda w: (
                p_map[w.prize_id].draw_order if w.prize_id in p_map else 9999,
                p_map[w.prize_id].rank if w.prize_id in p_map else 9999,
                w.id,
            ),
        )
        draws.append(
            {
                "name": c.name,
                "pump_name": pump_map.get(c.pump_id),
                "slug": c.slug,
                "drawn_at": _iso_utc(c.drawn_at),
                "pool_hash": c.pool_hash,
                "total_coupons": total_coupons,
                "public_url": f"/public/draw/{c.slug}",
                "winners": [
                    {
                        "prize_uuid": p_map[w.prize_id].uuid if w.prize_id in p_map else None,
                        "rank": p_map[w.prize_id].rank if w.prize_id in p_map else None,
                        "prize_title": p_map[w.prize_id].title if w.prize_id in p_map else "Prize",
                        "winning_coupon": format_coupon(w.winning_coupon_no),
                        "masked_phone": mask_phone(w.phone),
                        "photo_url": _winner_photo_url(w.photo_url),
                        "drawn_at": _iso_utc(w.drawn_at),
                    }
                    for w in camp_winners
                ],
            }
        )
    return {"draws": draws}


@router.post("/public/lookup")
def public_lookup_coupons(
    data: PublicLookupInput,
    request: Request,
    db: Session = Depends(get_db),
):
    _check_lookup_rate_limit(request)
    phone = normalize_phone(data.phone)
    campaign = _resolve_public_campaign(db, data.slug)
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active lucky draw campaign found.",
        )

    excluded = db.scalar(
        select(DrawExcludedPhone.id).where(
            DrawExcludedPhone.campaign_id == campaign.id,
            DrawExcludedPhone.phone == phone,
        )
    )
    if excluded:
        return {
            "campaign_name": campaign.name,
            "status": campaign.status,
            "draw_at": _iso_utc(campaign.draw_at),
            "total_coupons": 0,
            "ranges": [],
            "excluded": True,
            "won_prize": None,
        }

    total, ranges, _name = _phone_coupon_summary(db, campaign.id, phone)
    entry_rows = list(
        db.scalars(
            select(DrawEntry)
            .where(
                DrawEntry.campaign_id == campaign.id,
                DrawEntry.phone == phone,
                DrawEntry.voided.is_(False),
            )
            .order_by(DrawEntry.id.desc())
        ).all()
    )
    won_prize = None
    if campaign.status == "completed":
        winner = db.scalar(
            select(DrawWinner).where(
                DrawWinner.campaign_id == campaign.id,
                DrawWinner.phone == phone,
            )
        )
        if winner:
            prize = db.scalar(select(DrawPrize).where(DrawPrize.id == winner.prize_id))
            won_prize = {
                "rank": prize.rank if prize else None,
                "title": prize.title if prize else "Prize",
                "winning_coupon": format_coupon(winner.winning_coupon_no),
            }

    # Returns coupon slips with date/time/fuel/amount (no name or full phone exposed).
    return {
        "campaign_name": campaign.name,
        "masked_phone": mask_phone(phone),
        "status": campaign.status,
        "draw_at": _iso_utc(campaign.draw_at),
        "total_coupons": total,
        "ranges": ranges,
        "excluded": False,
        "won_prize": won_prize,
        "entries": [
            {
                "slip_no": f"SLIP-{e.id:04d}",
                "coupon_range": format_range(e.start_no, e.end_no),
                "coupon_count": e.coupon_count,
                "fuel_type": e.fuel_type,
                "amount": float(e.amount),
                "litres": float(e.litres) if e.litres is not None else None,
                "rate_per_litre": float(e.rate_per_litre) if e.rate_per_litre is not None else None,
                "created_at": (_as_utc(e.created_at) or e.created_at).isoformat(),
            }
            for e in entry_rows
        ],
    }


# ─── STAFF Endpoints (OPERATOR, MANAGER, ADMIN) ──────────────────────────────


@router.get("/active", dependencies=[Depends(get_current_user)])
def get_active_campaign_staff(db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_active_campaign_for_pump(db)
    if not campaign:
        return {"campaign": None}
    _eligible, _excluded, total_entries, total_coupons = _eligible_totals(db, campaign.id)
    data = _campaign_to_dict(campaign)
    data["total_entries"] = total_entries
    data["total_coupons"] = total_coupons
    return {"campaign": data}


@router.get("/suggest", dependencies=[Depends(get_current_user)])
def suggest_customers(
    q: str = Query("", max_length=60),
    campaign_uuid: str | None = Query(None),
    db: Session = Depends(get_db),
):
    _require_pump_id()
    campaign = (
        _get_campaign_by_uuid_or_404(db, campaign_uuid)
        if campaign_uuid
        else _get_active_campaign_for_pump(db)
    )
    term = q.strip().lower()

    # Filter & cap in SQL so autocomplete stays fast even with 10,000+ entries.
    from sqlalchemy import case, or_

    phone_stmt = (
        select(
            DrawEntry.phone,
            func.max(DrawEntry.id).label("last_id"),
        )
        .where(DrawEntry.voided.is_(False))
    )
    if term:
        pattern = f"%{term}%"
        phone_stmt = phone_stmt.where(
            or_(
                DrawEntry.phone.ilike(pattern),
                func.coalesce(DrawEntry.name, "").ilike(pattern),
            )
        )
    matched_phones = [
        row.phone
        for row in db.execute(
            phone_stmt.group_by(DrawEntry.phone)
            .order_by(func.max(DrawEntry.id).desc())
            .limit(15)
        ).all()
    ]
    if not matched_phones:
        return []

    active_campaign_id = campaign.id if campaign else None
    rows = db.execute(
        select(
            DrawEntry.phone,
            DrawEntry.name,
            case(
                (DrawEntry.campaign_id == active_campaign_id, DrawEntry.coupon_count),
                else_=0,
            ).label("active_coupons"),
            DrawEntry.id,
        )
        .where(
            DrawEntry.voided.is_(False),
            DrawEntry.phone.in_(matched_phones),
        )
        .order_by(DrawEntry.id.desc())
    ).all()

    seen: dict[str, dict] = {
        p: {"phone": p, "name": "", "total_coupons": 0} for p in matched_phones
    }
    for phone, name, active_coupons, _eid in rows:
        rec = seen[phone]
        if not rec["name"] and name:
            rec["name"] = name
        rec["total_coupons"] += active_coupons or 0

    return [seen[p] for p in matched_phones]


@router.get("/lookup", dependencies=[Depends(get_current_user)])
def staff_lookup_phone(
    phone: str = Query(...),
    campaign_uuid: str | None = Query(None),
    db: Session = Depends(get_db),
):
    _require_pump_id()
    normalized = normalize_phone(phone)
    campaign = (
        _get_campaign_by_uuid_or_404(db, campaign_uuid)
        if campaign_uuid
        else _get_active_campaign_for_pump(db)
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="No active campaign found.")

    total, ranges, name = _phone_coupon_summary(db, campaign.id, normalized)
    return {
        "phone": normalized,
        "name": name,
        "total_coupons": total,
        "ranges": ranges,
    }


@router.get("/entries/recent", dependencies=[Depends(get_current_user)])
def list_recent_entries(
    campaign_uuid: str | None = Query(None),
    limit: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
):
    _require_pump_id()
    campaign = (
        _get_campaign_by_uuid_or_404(db, campaign_uuid)
        if campaign_uuid
        else _get_active_campaign_for_pump(db)
    )
    if not campaign:
        return []

    rows = list(
        db.scalars(
            select(DrawEntry)
            .where(DrawEntry.campaign_id == campaign.id)
            .order_by(DrawEntry.id.desc())
            .limit(limit)
        ).all()
    )
    return [
        {
            "uuid": r.uuid,
            "phone": r.phone,
            "name": r.name,
            "vehicle_no": r.vehicle_no,
            "fuel_type": r.fuel_type,
            "amount": float(r.amount),
            "litres": float(r.litres) if r.litres is not None else None,
            "rate_per_litre": float(r.rate_per_litre) if r.rate_per_litre is not None else None,
            "coupon_count": r.coupon_count,
            "coupon_range": format_range(r.start_no, r.end_no),
            "entered_by_name": r.entered_by_name,
            "voided": r.voided,
            "void_reason": r.void_reason,
            "created_at": _iso_utc(r.created_at),
        }
        for r in rows
    ]


@router.post("/entries", status_code=status.HTTP_201_CREATED)
def create_entry(
    data: CreateEntryInput,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pump_id = _require_pump_id()
    phone = normalize_phone(data.phone)
    campaign = (
        _get_campaign_by_uuid_or_404(db, data.campaign_uuid)
        if data.campaign_uuid
        else _get_active_campaign_for_pump(db)
    )
    if not campaign:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active lucky draw campaign. Ask the owner to create one first.",
        )

    if campaign.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Entries are closed for this campaign.",
        )

    cutoff = _as_utc(campaign.entry_cutoff_at)
    if cutoff and datetime.now(timezone.utc) > cutoff:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Entry cutoff time has passed for this campaign.",
        )

    is_excluded = db.scalar(
        select(DrawExcludedPhone.id).where(
            DrawExcludedPhone.campaign_id == campaign.id,
            DrawExcludedPhone.phone == phone,
        )
    )
    if is_excluded:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This number is excluded (staff/family) from the lucky draw.",
        )

    # Resolve amount from direct ₹ or Litres × Rate.
    litres = data.litres
    rate = data.rate_per_litre
    if data.amount is not None:
        amount = data.amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    elif data.litres is not None:
        if rate is None:
            rate = (
                campaign.petrol_rate_per_litre
                if data.fuel_type == "PETROL"
                else campaign.diesel_rate_per_litre
            )
        amount = (data.litres * rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter either amount (₹) or litres.",
        )

    # Per-bill coupon math: floor(amount / threshold) independently per bill.
    # Example: ₹300 today (=1) + ₹300 next day (=1) => 2 coupons total.
    threshold = (
        campaign.petrol_per_coupon
        if data.fuel_type == "PETROL"
        else campaign.diesel_per_coupon
    )
    coupon_count = int(amount // threshold)
    if coupon_count < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Not eligible: minimum ₹{threshold:.0f} required for 1 {data.fuel_type.title()} coupon.",
        )

    # Lock campaign row and force-reload from DB before daily-cap check and coupon numbering
    # so SQLAlchemy never returns stale cached next_coupon_no/status/cap on PostgreSQL.
    locked_campaign = db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.id == campaign.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ) or campaign
    if locked_campaign.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Entries are closed for this campaign.",
        )
    locked_cutoff = _as_utc(locked_campaign.entry_cutoff_at)
    if locked_cutoff and datetime.now(timezone.utc) > locked_cutoff:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Entry cutoff time has passed for this campaign.",
        )

    # Daily fill cap check (IST day boundaries).
    if locked_campaign.daily_fill_cap_per_phone > 0:
        day_start, day_end = _ist_day_bounds_utc()
        today_count = db.scalar(
            select(func.count(DrawEntry.id)).where(
                DrawEntry.campaign_id == locked_campaign.id,
                DrawEntry.phone == phone,
                DrawEntry.voided.is_(False),
                DrawEntry.created_at >= day_start,
                DrawEntry.created_at < day_end,
            )
        ) or 0
        if today_count >= locked_campaign.daily_fill_cap_per_phone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Daily limit reached ({locked_campaign.daily_fill_cap_per_phone} fills/day for this phone).",
            )

    start_no = locked_campaign.next_coupon_no
    end_no = start_no + coupon_count - 1
    locked_campaign.next_coupon_no = end_no + 1

    clean_name = (data.name or "").strip() or None
    if not clean_name:
        # Auto-reuse saved name from any earlier entry for this phone on this pump.
        clean_name = db.scalar(
            select(DrawEntry.name)
            .where(
                DrawEntry.phone == phone,
                DrawEntry.name.is_not(None),
                DrawEntry.name != "",
                DrawEntry.voided.is_(False),
            )
            .order_by(DrawEntry.id.desc())
            .limit(1)
        )
    entry = DrawEntry(
        pump_id=pump_id,
        campaign_id=campaign.id,
        phone=phone,
        name=clean_name,
        vehicle_no=(data.vehicle_no or "").strip().upper() or None,
        fuel_type=data.fuel_type,
        litres=litres,
        rate_per_litre=rate,
        amount=amount,
        coupon_count=coupon_count,
        start_no=start_no,
        end_no=end_no,
        entered_by_user_id=current_user.id,
        entered_by_name=current_user.full_name or current_user.username,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    total_for_phone, ranges, _ = _phone_coupon_summary(db, campaign.id, phone)
    return {
        "uuid": entry.uuid,
        "phone": entry.phone,
        "name": entry.name,
        "vehicle_no": entry.vehicle_no,
        "fuel_type": entry.fuel_type,
        "amount": float(entry.amount),
        "coupon_count": entry.coupon_count,
        "coupon_range": format_range(entry.start_no, entry.end_no),
        "total_coupons_for_phone": total_for_phone,
        "all_ranges_for_phone": ranges,
        "created_at": _iso_utc(entry.created_at),
    }


# ─── ADMIN / MANAGER Endpoints ───────────────────────────────────────────────


@router.get(
    "/campaigns",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def list_campaigns(db: Session = Depends(get_db)):
    _require_pump_id()
    campaigns = list(
        db.scalars(select(DrawCampaign).order_by(DrawCampaign.id.desc())).all()
    )
    result = []
    for c in campaigns:
        _eligible, _excl, entry_count, coupon_count = _eligible_totals(db, c.id)
        prize_rows = list(
            db.scalars(select(DrawPrize).where(DrawPrize.campaign_id == c.id)).all()
        )
        item = _campaign_to_dict(c)
        item["total_entries"] = entry_count
        item["total_coupons"] = coupon_count
        item["prize_count"] = len(prize_rows)
        item["total_prize_value"] = sum(float(p.value) for p in prize_rows)
        result.append(item)
    return result


@router.post(
    "/campaigns",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def create_campaign(data: CampaignCreateInput, db: Session = Depends(get_db)):
    pump_id = _require_pump_id()
    raw_slug = _slugify(data.slug or data.name)
    slug = raw_slug
    existing = db.scalar(
        select(DrawCampaign.id).where(DrawCampaign.slug == slug)
    )
    if existing:
        slug = f"{raw_slug}-{secrets.token_hex(2)}"

    campaign = DrawCampaign(
        pump_id=pump_id,
        name=data.name.strip(),
        slug=slug,
        status="active",
        start_at=data.start_at,
        entry_cutoff_at=data.entry_cutoff_at,
        draw_at=data.draw_at,
        petrol_per_coupon=data.petrol_per_coupon,
        diesel_per_coupon=data.diesel_per_coupon,
        petrol_rate_per_litre=data.petrol_rate_per_litre,
        diesel_rate_per_litre=data.diesel_rate_per_litre,
        daily_fill_cap_per_phone=data.daily_fill_cap_per_phone,
        whatsapp_channel_url=(data.whatsapp_channel_url or "").strip() or None,
        rules_text=(data.rules_text or "").strip() or None,
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    return _campaign_to_dict(campaign)


@router.patch(
    "/campaigns/{campaign_uuid}",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def update_campaign(
    campaign_uuid: str,
    data: CampaignUpdateInput,
    db: Session = Depends(get_db),
):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Campaign is locked for review or already completed.",
        )

    updates = data.model_dump(exclude_unset=True)
    for field, val in updates.items():
        if field in ("whatsapp_channel_url", "rules_text", "name") and isinstance(val, str):
            val = val.strip() or None if field != "name" else val.strip()
        setattr(campaign, field, val)
    if updates.get("status") == "active":
        campaign.pool_hash = None

    db.commit()
    db.refresh(campaign)
    return _campaign_to_dict(campaign)


@router.delete(
    "/campaigns/{campaign_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def delete_campaign(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    photo_paths = [
        p for p in db.scalars(
            select(DrawWinner.photo_url).where(
                DrawWinner.campaign_id == campaign.id,
                DrawWinner.photo_url.is_not(None),
            )
        ).all()
        if p
    ]
    db.delete(campaign)
    db.commit()
    for p in photo_paths:
        _delete_local_storage_file(p)


@router.get(
    "/campaigns/{campaign_uuid}/stats",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def get_campaign_stats(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)

    all_entries = list(
        db.scalars(
            select(DrawEntry)
            .where(DrawEntry.campaign_id == campaign.id)
            .order_by(DrawEntry.id.desc())
        ).all()
    )
    exclusions = list(
        db.scalars(
            select(DrawExcludedPhone)
            .where(DrawExcludedPhone.campaign_id == campaign.id)
            .order_by(DrawExcludedPhone.id.desc())
        ).all()
    )
    excluded_set = {x.phone for x in exclusions}

    prizes = list(
        db.scalars(
            select(DrawPrize)
            .where(DrawPrize.campaign_id == campaign.id)
            .order_by(DrawPrize.draw_order.asc(), DrawPrize.rank.asc())
        ).all()
    )
    winners = list(
        db.scalars(
            select(DrawWinner)
            .where(DrawWinner.campaign_id == campaign.id)
            .order_by(DrawWinner.drawn_at.asc(), DrawWinner.id.asc())
        ).all()
    )
    prize_map = {p.id: p for p in prizes}
    winners.sort(
        key=lambda w: (
            prize_map[w.prize_id].draw_order if w.prize_id in prize_map else 9999,
            prize_map[w.prize_id].rank if w.prize_id in prize_map else 9999,
            w.id,
        )
    )

    day_start, day_end = _ist_day_bounds_utc()
    petrol_amount = Decimal("0.00")
    diesel_amount = Decimal("0.00")
    today_amount = Decimal("0.00")
    today_coupons = 0
    voided_count = 0
    eligible_entries = 0
    total_coupons = 0

    by_phone: dict[str, dict] = {}
    by_attendant: dict[str, dict] = {}

    for e in all_entries:
        if e.voided:
            voided_count += 1
            continue
        if e.phone in excluded_set:
            continue
        eligible_entries += 1
        total_coupons += e.coupon_count
        if e.fuel_type == "PETROL":
            petrol_amount += e.amount
        else:
            diesel_amount += e.amount

        created = _as_utc(e.created_at)
        if created and day_start <= created < day_end:
            today_amount += e.amount
            today_coupons += e.coupon_count

        p_rec = by_phone.setdefault(
            e.phone, {"phone": e.phone, "name": e.name or "", "fills": 0, "coupons": 0, "amount": Decimal("0.00")}
        )
        if not p_rec["name"] and e.name:
            p_rec["name"] = e.name
        p_rec["fills"] += 1
        p_rec["coupons"] += e.coupon_count
        p_rec["amount"] += e.amount

        att_key = e.entered_by_name or "Unknown"
        a_rec = by_attendant.setdefault(
            att_key, {"name": att_key, "fills": 0, "coupons": 0, "amount": Decimal("0.00")}
        )
        a_rec["fills"] += 1
        a_rec["coupons"] += e.coupon_count
        a_rec["amount"] += e.amount

    top_phones = sorted(by_phone.values(), key=lambda x: x["coupons"], reverse=True)[:15]
    attendants = sorted(by_attendant.values(), key=lambda x: x["fills"], reverse=True)

    # Read-only cross-check against Today's Closing (IST date) for this pump.
    today_ist = datetime.now(IST).date()
    today_closing = db.scalar(
        select(DayClosing).where(DayClosing.closing_date == today_ist)
    )
    today_closing_sales = (
        Decimal(str(today_closing.gross_meter_sales))
        if today_closing is not None
        else None
    )
    today_coupon_exceeds_sales = (
        today_closing_sales is not None and today_amount > today_closing_sales
    )

    def _find_entry_for_coupon(coupon_no: int) -> DrawEntry | None:
        return next(
            (e for e in all_entries if e.start_no <= coupon_no <= e.end_no),
            None,
        )

    winner_rows = []
    for w in winners:
        src = _find_entry_for_coupon(w.winning_coupon_no)
        winner_rows.append(
            {
                "uuid": w.uuid,
                "rank": prize_map[w.prize_id].rank if w.prize_id in prize_map else None,
                "prize_title": prize_map[w.prize_id].title if w.prize_id in prize_map else "Prize",
                "prize_value": float(prize_map[w.prize_id].value) if w.prize_id in prize_map else 0,
                "winning_coupon": format_coupon(w.winning_coupon_no),
                "phone": w.phone,
                "name": w.name,
                "claim_status": w.claim_status,
                "claim_notes": w.claim_notes,
                "photo_url": _winner_photo_url(w.photo_url),
                "drawn_at": _iso_utc(w.drawn_at),
                "claimed_at": _iso_utc(w.claimed_at),
                "entered_by_name": src.entered_by_name if src else None,
                "entry_created_at": _iso_utc(src.created_at) if src else None,
                "entry_fuel_type": src.fuel_type if src else None,
                "entry_amount": float(src.amount) if src else None,
                "entry_slip_no": f"SLIP-{src.id:04d}" if src else None,
                "entry_vehicle_no": src.vehicle_no if src else None,
            }
        )

    return {
        "campaign": _campaign_to_dict(campaign),
        "summary": {
            "eligible_entries": eligible_entries,
            "voided_entries": voided_count,
            "total_coupons": total_coupons,
            "unique_phones": len(by_phone),
            "petrol_amount": float(petrol_amount),
            "diesel_amount": float(diesel_amount),
            "total_amount": float(petrol_amount + diesel_amount),
            "today_amount": float(today_amount),
            "today_coupons": today_coupons,
            "today_closing_sales": float(today_closing_sales) if today_closing_sales is not None else None,
            "today_coupon_exceeds_sales": today_coupon_exceeds_sales,
        },
        "top_phones": [
            {
                "phone": p["phone"],
                "name": p["name"],
                "fills": p["fills"],
                "coupons": p["coupons"],
                "amount": float(p["amount"]),
            }
            for p in top_phones
        ],
        "attendants": [
            {
                "name": a["name"],
                "fills": a["fills"],
                "coupons": a["coupons"],
                "amount": float(a["amount"]),
            }
            for a in attendants
        ],
        "prizes": [
            {
                "uuid": p.uuid,
                "rank": p.rank,
                "title": p.title,
                "value": float(p.value),
                "draw_order": p.draw_order,
                "tds_warning": p.value > Decimal("10000"),
            }
            for p in prizes
        ],
        "winners": winner_rows,
        "exclusions": [
            {"uuid": x.uuid, "phone": x.phone, "label": x.label}
            for x in exclusions
        ],
        "entries_total": len(all_entries),
        "entries": [
            {
                "uuid": e.uuid,
                "phone": e.phone,
                "name": e.name,
                "vehicle_no": e.vehicle_no,
                "fuel_type": e.fuel_type,
                "amount": float(e.amount),
                "litres": float(e.litres) if e.litres is not None else None,
                "coupon_count": e.coupon_count,
                "coupon_range": format_range(e.start_no, e.end_no),
                "entered_by_name": e.entered_by_name,
                "voided": e.voided,
                "void_reason": e.void_reason,
                "created_at": _iso_utc(e.created_at),
            }
            for e in all_entries[:200]
        ],
    }


@router.get(
    "/campaigns/{campaign_uuid}/entries",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def list_campaign_entries(
    campaign_uuid: str,
    offset: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    db: Session = Depends(get_db),
):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    total = db.scalar(
        select(func.count(DrawEntry.id)).where(DrawEntry.campaign_id == campaign.id)
    ) or 0
    rows = list(
        db.scalars(
            select(DrawEntry)
            .where(DrawEntry.campaign_id == campaign.id)
            .order_by(DrawEntry.id.desc())
            .offset(offset)
            .limit(limit)
        ).all()
    )
    return {
        "total": total,
        "offset": offset,
        "entries": [
            {
                "uuid": e.uuid,
                "phone": e.phone,
                "name": e.name,
                "vehicle_no": e.vehicle_no,
                "fuel_type": e.fuel_type,
                "amount": float(e.amount),
                "litres": float(e.litres) if e.litres is not None else None,
                "coupon_count": e.coupon_count,
                "coupon_range": format_range(e.start_no, e.end_no),
                "entered_by_name": e.entered_by_name,
                "voided": e.voided,
                "void_reason": e.void_reason,
                "created_at": _iso_utc(e.created_at),
            }
            for e in rows
        ],
    }


@router.get(
    "/campaigns/{campaign_uuid}/export-customers",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def export_campaign_customers_csv(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    eligible, _excluded, _entry_count, _total_coupons = _eligible_totals(db, campaign.id)

    agg: dict[str, dict] = {}
    for e in eligible:
        created = (_as_utc(e.created_at) or e.created_at).astimezone(IST)
        rec = agg.get(e.phone)
        if rec is None:
            rec = {
                "phone": e.phone,
                "name": e.name or "",
                "fills": 0,
                "coupons": 0,
                "amount": Decimal("0.00"),
                "first_at": created,
                "last_at": created,
            }
            agg[e.phone] = rec
        else:
            if e.name:
                rec["name"] = e.name
            if created < rec["first_at"]:
                rec["first_at"] = created
            if created > rec["last_at"]:
                rec["last_at"] = created
        rec["fills"] += 1
        rec["coupons"] += e.coupon_count
        rec["amount"] += e.amount

    def _safe_cell(val: str) -> str:
        # Neutralize CSV formula injection in Excel/Sheets.
        return f"'{val}" if val and val[0] in ("=", "+", "-", "@") else val

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Phone", "Name", "Fills", "Coupons", "Amount_INR", "First_Fill_IST", "Last_Fill_IST"])
    for rec in sorted(agg.values(), key=lambda x: (-x["coupons"], x["phone"])):
        writer.writerow([
            rec["phone"],
            _safe_cell(rec["name"]),
            rec["fills"],
            rec["coupons"],
            f"{rec['amount']:.2f}",
            rec["first_at"].strftime("%Y-%m-%d %H:%M"),
            rec["last_at"].strftime("%Y-%m-%d %H:%M"),
        ])

    buf.seek(0)
    filename = f"{campaign.slug}-all-customers.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/entries/{entry_uuid}/void",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def void_entry(
    entry_uuid: str,
    data: VoidEntryInput,
    db: Session = Depends(get_db),
):
    _require_pump_id()
    entry = db.scalar(select(DrawEntry).where(DrawEntry.uuid == entry_uuid))
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found.")
    campaign = db.scalar(select(DrawCampaign).where(DrawCampaign.id == entry.campaign_id))
    if campaign and campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=409,
            detail="Cannot void entries while draw is in review or completed.",
        )
    entry.voided = True
    entry.void_reason = data.reason.strip()
    db.commit()
    return {"uuid": entry.uuid, "voided": True, "void_reason": entry.void_reason}


@router.post(
    "/campaigns/{campaign_uuid}/prizes",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def add_prize(campaign_uuid: str, data: PrizeInput, db: Session = Depends(get_db)):
    pump_id = _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(status_code=409, detail="Cannot modify prizes while draw is in review or completed.")
    prize = DrawPrize(
        pump_id=pump_id,
        campaign_id=campaign.id,
        rank=data.rank,
        title=data.title.strip(),
        value=data.value,
        draw_order=data.draw_order or data.rank,
    )
    db.add(prize)
    db.commit()
    db.refresh(prize)
    return {
        "uuid": prize.uuid,
        "rank": prize.rank,
        "title": prize.title,
        "value": float(prize.value),
        "draw_order": prize.draw_order,
    }


@router.patch(
    "/prizes/{prize_uuid}",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def update_prize(prize_uuid: str, data: PrizeInput, db: Session = Depends(get_db)):
    _require_pump_id()
    prize = db.scalar(select(DrawPrize).where(DrawPrize.uuid == prize_uuid))
    if not prize:
        raise HTTPException(status_code=404, detail="Prize not found.")
    campaign = db.scalar(select(DrawCampaign).where(DrawCampaign.id == prize.campaign_id))
    if campaign and campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=409,
            detail="Cannot edit prizes while draw is in review or completed.",
        )
    prize.rank = data.rank
    prize.title = data.title.strip()
    prize.value = data.value
    prize.draw_order = data.draw_order or data.rank
    db.commit()
    db.refresh(prize)
    return {
        "uuid": prize.uuid,
        "rank": prize.rank,
        "title": prize.title,
        "value": float(prize.value),
        "draw_order": prize.draw_order,
        "tds_warning": prize.value > Decimal("10000"),
    }


@router.delete(
    "/prizes/{prize_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def delete_prize(prize_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    prize = db.scalar(select(DrawPrize).where(DrawPrize.uuid == prize_uuid))
    if not prize:
        raise HTTPException(status_code=404, detail="Prize not found.")
    campaign = db.scalar(select(DrawCampaign).where(DrawCampaign.id == prize.campaign_id))
    if campaign and campaign.status in ("review", "completed"):
        raise HTTPException(status_code=409, detail="Cannot delete prizes while draw is in review or completed.")
    db.delete(prize)
    db.commit()


def _serialize_preset(item: dict) -> dict:
    prizes = item.get("prizes") or []
    return {
        "id": item["id"],
        "name": item["name"],
        "prizes": prizes,
        "total_winners": len(prizes),
        "total_value": sum(float(p.get("value", 0)) for p in prizes),
    }


@router.get(
    "/prize-presets",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def list_prize_presets(db: Session = Depends(get_db)):
    _require_pump_id()
    saved = _setting_service.get_setting(db, _PRIZE_PRESETS_KEY) or []
    return [_serialize_preset(p) for p in saved if isinstance(p, dict) and p.get("id")]


@router.post(
    "/prize-presets",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def create_prize_preset(data: PrizePresetInput, db: Session = Depends(get_db)):
    _require_pump_id()
    saved = list(_setting_service.get_setting(db, _PRIZE_PRESETS_KEY) or [])
    if len(saved) >= 50:
        raise HTTPException(status_code=400, detail="Maximum 50 prize presets allowed.")
    preset = {
        "id": uuid4().hex[:12],
        "name": data.name.strip(),
        "prizes": [
            {
                "rank": p.rank,
                "title": p.title.strip(),
                "value": float(p.value),
                "draw_order": p.draw_order or p.rank,
            }
            for p in sorted(data.prizes, key=lambda x: (x.rank, x.draw_order or x.rank))
        ],
    }
    saved.append(preset)
    _setting_service.upsert_setting(db, _PRIZE_PRESETS_KEY, saved)
    return _serialize_preset(preset)


@router.patch(
    "/prize-presets/{preset_id}",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def update_prize_preset(preset_id: str, data: PrizePresetInput, db: Session = Depends(get_db)):
    _require_pump_id()
    saved = list(_setting_service.get_setting(db, _PRIZE_PRESETS_KEY) or [])
    idx = next((i for i, p in enumerate(saved) if p.get("id") == preset_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Prize preset not found.")
    updated = {
        "id": preset_id,
        "name": data.name.strip(),
        "prizes": [
            {
                "rank": p.rank,
                "title": p.title.strip(),
                "value": float(p.value),
                "draw_order": p.draw_order or p.rank,
            }
            for p in sorted(data.prizes, key=lambda x: (x.rank, x.draw_order or x.rank))
        ],
    }
    saved[idx] = updated
    _setting_service.upsert_setting(db, _PRIZE_PRESETS_KEY, saved)
    return _serialize_preset(updated)


@router.delete(
    "/prize-presets/{preset_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def delete_prize_preset(preset_id: str, db: Session = Depends(get_db)):
    _require_pump_id()
    saved = list(_setting_service.get_setting(db, _PRIZE_PRESETS_KEY) or [])
    next_saved = [p for p in saved if p.get("id") != preset_id]
    if len(next_saved) == len(saved):
        raise HTTPException(status_code=404, detail="Prize preset not found.")
    _setting_service.upsert_setting(db, _PRIZE_PRESETS_KEY, next_saved)


@router.post(
    "/campaigns/{campaign_uuid}/apply-prizes",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def apply_campaign_prizes(
    campaign_uuid: str,
    data: ApplyPrizesInput,
    db: Session = Depends(get_db),
):
    pump_id = _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=409,
            detail="Cannot modify prizes while draw is in review or completed.",
        )
    if data.replace:
        has_winners = db.scalar(
            select(DrawWinner.id).where(DrawWinner.campaign_id == campaign.id).limit(1)
        )
        if has_winners:
            raise HTTPException(
                status_code=409,
                detail="Cannot replace prizes after winners have been drawn.",
            )
        for existing in db.scalars(
            select(DrawPrize).where(DrawPrize.campaign_id == campaign.id)
        ).all():
            db.delete(existing)
        db.flush()

    created = []
    for p in data.prizes:
        row = DrawPrize(
            pump_id=pump_id,
            campaign_id=campaign.id,
            rank=p.rank,
            title=p.title.strip(),
            value=p.value,
            draw_order=p.draw_order or p.rank,
        )
        db.add(row)
        created.append(row)
    db.commit()
    return {"added": len(created), "replaced": data.replace}


@router.delete(
    "/campaigns/{campaign_uuid}/prizes",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def clear_campaign_prizes(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=409,
            detail="Cannot clear prizes while draw is in review or completed.",
        )
    has_winners = db.scalar(
        select(DrawWinner.id).where(DrawWinner.campaign_id == campaign.id).limit(1)
    )
    if has_winners:
        raise HTTPException(
            status_code=409,
            detail="Cannot clear prizes after winners have been drawn.",
        )
    for p in db.scalars(select(DrawPrize).where(DrawPrize.campaign_id == campaign.id)).all():
        db.delete(p)
    db.commit()


@router.post(
    "/campaigns/{campaign_uuid}/exclusions",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def add_exclusion(
    campaign_uuid: str,
    data: ExclusionInput,
    db: Session = Depends(get_db),
):
    pump_id = _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot modify exclusions while draw is in review or completed.",
        )
    phone = normalize_phone(data.phone)
    exists = db.scalar(
        select(DrawExcludedPhone.id).where(
            DrawExcludedPhone.campaign_id == campaign.id,
            DrawExcludedPhone.phone == phone,
        )
    )
    if exists:
        raise HTTPException(status_code=409, detail="Phone number is already excluded.")
    excl = DrawExcludedPhone(
        pump_id=pump_id,
        campaign_id=campaign.id,
        phone=phone,
        label=(data.label or "").strip() or None,
    )
    db.add(excl)
    db.commit()
    db.refresh(excl)
    return {"uuid": excl.uuid, "phone": excl.phone, "label": excl.label}


@router.delete(
    "/exclusions/{exclusion_uuid}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def delete_exclusion(exclusion_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    excl = db.scalar(
        select(DrawExcludedPhone).where(DrawExcludedPhone.uuid == exclusion_uuid)
    )
    if not excl:
        raise HTTPException(status_code=404, detail="Exclusion not found.")
    campaign = db.scalar(select(DrawCampaign).where(DrawCampaign.id == excl.campaign_id))
    if campaign and campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot modify exclusions while draw is in review or completed.",
        )
    db.delete(excl)
    db.commit()


@router.post(
    "/campaigns/{campaign_uuid}/freeze",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def freeze_campaign(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = _get_campaign_by_uuid_or_404(db, campaign_uuid)
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=409,
            detail="Campaign is already drawn or completed.",
        )
    eligible, excluded, entry_count, total_coupons = _eligible_totals(db, campaign.id)
    campaign.status = "frozen"
    campaign.pool_hash = _compute_pool_hash(eligible, excluded)
    db.commit()
    return {
        "status": campaign.status,
        "pool_hash": campaign.pool_hash,
        "eligible_entries": entry_count,
        "total_coupons": total_coupons,
    }


@router.post(
    "/campaigns/{campaign_uuid}/draw",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def run_lucky_draw(campaign_uuid: str, db: Session = Depends(get_db)):
    pump_id = _require_pump_id()
    campaign = db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.uuid == campaign_uuid)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if campaign.status in ("review", "completed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Draw has already been run. Re-roll individual winners or finalize in review.",
        )

    prizes = list(
        db.scalars(
            select(DrawPrize)
            .where(DrawPrize.campaign_id == campaign.id)
            .order_by(DrawPrize.draw_order.asc(), DrawPrize.rank.asc())
        ).all()
    )
    if not prizes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Add at least one prize before starting the draw.",
        )

    eligible, excluded, _entry_count, total_coupons = _eligible_totals(db, campaign.id)
    if total_coupons == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No eligible coupons to draw.",
        )

    # Freeze snapshot hash for audit/public proof.
    campaign.pool_hash = _compute_pool_hash(eligible, excluded)

    # Map each phone to its coupon ranges & latest non-empty name.
    phone_entries: dict[str, list[DrawEntry]] = defaultdict(list)
    phone_names: dict[str, str | None] = {}
    for e in eligible:
        phone_entries[e.phone].append(e)
        if e.name:
            phone_names[e.phone] = e.name

    won_phones: set[str] = set()
    now = datetime.now(timezone.utc)
    created_winners: list[tuple[DrawPrize, DrawWinner]] = []

    for prize in prizes:
        # Build weighted pool excluding every phone that already won a prize.
        # Guarantees max 1 reward per person/phone even if they hold 100+ coupons.
        remaining_entries = [
            e for p, rows in phone_entries.items() if p not in won_phones for e in rows
        ]
        chosen = _pick_weighted_coupon(remaining_entries)
        if chosen is None:
            break
        chosen_entry, winning_coupon_no = chosen

        won_phones.add(chosen_entry.phone)
        winner = DrawWinner(
            pump_id=pump_id,
            campaign_id=campaign.id,
            prize_id=prize.id,
            phone=chosen_entry.phone,
            name=phone_names.get(chosen_entry.phone),
            winning_coupon_no=winning_coupon_no,
            claim_status="pending",
            drawn_at=now,
        )
        db.add(winner)
        created_winners.append((prize, winner))

    # Stage 1: hold results privately in "review" so owner can verify & re-roll mismatches.
    campaign.status = "review"
    db.commit()

    return {
        "status": campaign.status,
        "drawn_at": now.isoformat(),
        "pool_hash": campaign.pool_hash,
        "winners": [
            {
                "uuid": w.uuid,
                "rank": p.rank,
                "prize_title": p.title,
                "winning_coupon": format_coupon(w.winning_coupon_no),
                "phone": w.phone,
                "masked_phone": mask_phone(w.phone),
                "name": w.name,
            }
            for p, w in created_winners
        ],
    }


@router.post(
    "/winners/{winner_uuid}/reroll",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def reroll_winner(
    winner_uuid: str,
    data: WinnerRerollInput,
    db: Session = Depends(get_db),
):
    pump_id = _require_pump_id()
    winner = db.scalar(
        select(DrawWinner)
        .where(DrawWinner.uuid == winner_uuid)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not winner:
        raise HTTPException(status_code=404, detail="Winner not found.")

    campaign = db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.id == winner.campaign_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if campaign.status != "review":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Winners can only be re-rolled during private review before finalizing.",
        )

    prize = db.scalar(select(DrawPrize).where(DrawPrize.id == winner.prize_id))
    old_phone = winner.phone
    reason = (data.reason or "").strip() or "Re-rolled during review"

    other_winner_phones = set(
        db.scalars(
            select(DrawWinner.phone).where(
                DrawWinner.campaign_id == campaign.id,
                DrawWinner.id != winner.id,
            )
        ).all()
    )
    eligible, excluded, _entry_count, _total_coupons = _eligible_totals(db, campaign.id)
    remaining_entries = [
        e
        for e in eligible
        if e.phone != old_phone and e.phone not in other_winner_phones
    ]
    chosen = _pick_weighted_coupon(remaining_entries)
    if chosen is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No other eligible participants remain to replace this winner.",
        )
    chosen_entry, winning_coupon_no = chosen

    # Disqualify the mismatched phone for this campaign so it cannot win again.
    if old_phone not in excluded:
        label = f"Disqualified (#{prize.rank if prize else '?'}): {reason}"[:100]
        db.add(
            DrawExcludedPhone(
                pump_id=pump_id,
                campaign_id=campaign.id,
                phone=old_phone,
                label=label,
            )
        )
        excluded.add(old_phone)

    latest_name = db.scalar(
        select(DrawEntry.name)
        .where(
            DrawEntry.campaign_id == campaign.id,
            DrawEntry.phone == chosen_entry.phone,
            DrawEntry.name.is_not(None),
            DrawEntry.name != "",
            DrawEntry.voided.is_(False),
        )
        .order_by(DrawEntry.id.desc())
        .limit(1)
    )

    now = datetime.now(timezone.utc)
    old_photo = winner.photo_url
    winner.phone = chosen_entry.phone
    winner.name = latest_name
    winner.winning_coupon_no = winning_coupon_no
    winner.claim_status = "pending"
    winner.claim_notes = f"Re-rolled ({old_phone}): {reason}"[:255]
    winner.photo_url = None
    winner.drawn_at = now
    campaign.pool_hash = _compute_pool_hash(eligible, excluded)
    db.commit()
    _delete_local_storage_file(old_photo)

    return {
        "uuid": winner.uuid,
        "disqualified_phone": old_phone,
        "winning_coupon": format_coupon(winner.winning_coupon_no),
        "phone": winner.phone,
        "masked_phone": mask_phone(winner.phone),
        "name": winner.name,
        "claim_notes": winner.claim_notes,
        "pool_hash": campaign.pool_hash,
    }


@router.post(
    "/campaigns/{campaign_uuid}/finalize",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def finalize_campaign_draw(campaign_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    campaign = db.scalar(
        select(DrawCampaign)
        .where(DrawCampaign.uuid == campaign_uuid)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if campaign.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Draw is already finalized and live.",
        )
    if campaign.status != "review":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Run the draw first to review winners before finalizing.",
        )

    eligible, excluded, _entry_count, _total_coupons = _eligible_totals(db, campaign.id)
    now = datetime.now(timezone.utc)
    campaign.pool_hash = _compute_pool_hash(eligible, excluded)
    campaign.status = "completed"
    campaign.drawn_at = now
    db.commit()
    return {
        "status": campaign.status,
        "drawn_at": now.isoformat(),
        "pool_hash": campaign.pool_hash,
    }


@router.patch(
    "/winners/{winner_uuid}",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def update_winner_claim(
    winner_uuid: str,
    data: WinnerClaimUpdateInput,
    db: Session = Depends(get_db),
):
    _require_pump_id()
    winner = db.scalar(select(DrawWinner).where(DrawWinner.uuid == winner_uuid))
    if not winner:
        raise HTTPException(status_code=404, detail="Winner not found.")
    winner.claim_status = data.claim_status
    winner.claim_notes = (data.claim_notes or "").strip() or None
    if data.claim_status == "claimed" and winner.claimed_at is None:
        winner.claimed_at = datetime.now(timezone.utc)
    elif data.claim_status != "claimed":
        winner.claimed_at = None
    db.commit()
    return {
        "uuid": winner.uuid,
        "claim_status": winner.claim_status,
        "claim_notes": winner.claim_notes,
        "claimed_at": _iso_utc(winner.claimed_at),
    }


@router.post(
    "/winners/{winner_uuid}/photo",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
async def upload_winner_photo(
    winner_uuid: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    _require_pump_id()
    winner = db.scalar(select(DrawWinner).where(DrawWinner.uuid == winner_uuid))
    if not winner:
        raise HTTPException(status_code=404, detail="Winner not found.")

    if file.content_type not in _ALLOWED_PHOTO_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only JPG, PNG, and WebP images are supported.",
        )
    ext = Path(file.filename or "").suffix.lower()
    if ext not in _ALLOWED_PHOTO_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Only .jpg, .jpeg, .png, and .webp files are supported.",
        )

    raw_bytes = await file.read(_MAX_WINNER_PHOTO_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > _MAX_WINNER_PHOTO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File too large. Maximum allowed size is 10 MB.",
        )

    is_jpeg = raw_bytes.startswith(b"\xff\xd8\xff")
    is_png = raw_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP"
    if not (is_jpeg or is_png or is_webp):
        raise HTTPException(
            status_code=400,
            detail="Invalid image file content. Only real JPG, PNG, and WebP images are allowed.",
        )

    safe_ext = ".png" if is_png else ".webp" if is_webp else ".jpg"
    content_type = "image/png" if is_png else "image/webp" if is_webp else "image/jpeg"
    filename = f"draw-winner-{uuid4()}{safe_ext}"
    stored = storage_service.upload(io.BytesIO(raw_bytes), filename, content_type)
    # Avoid persisting 7-day expiring presigned URLs for private R2/B2 buckets.
    to_store = filename if (storage_service._r2_enabled and "X-Amz-Signature" in stored) else stored

    old_photo = winner.photo_url
    winner.photo_url = to_store
    db.commit()
    if old_photo != to_store:
        _delete_local_storage_file(old_photo)

    return {
        "uuid": winner.uuid,
        "photo_url": _winner_photo_url(winner.photo_url),
    }


@router.delete(
    "/winners/{winner_uuid}/photo",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MANAGER))],
)
def delete_winner_photo(winner_uuid: str, db: Session = Depends(get_db)):
    _require_pump_id()
    winner = db.scalar(select(DrawWinner).where(DrawWinner.uuid == winner_uuid))
    if not winner:
        raise HTTPException(status_code=404, detail="Winner not found.")
    old_photo = winner.photo_url
    winner.photo_url = None
    db.commit()
    _delete_local_storage_file(old_photo)
