from jose import JWTError, jwt
from sqlalchemy import select
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import settings
from app.core.enums import UserRole
from app.core.logging import get_logger
from app.core.security import ALGORITHM

logger = get_logger(__name__)
from app.database.scoping import active_pump_id, in_request_scope
from app.database.session import SessionLocal
from app.models.pump import Pump
from app.repositories.pump_repository import PumpRepository
from app.repositories.user_repository import UserRepository


class PumpScopingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        x_pump_uuid = request.headers.get("X-Pump-UUID")

        # Exempt anonymous public endpoints from request scope fail-closed guard
        # as customers do not carry a pump header.
        is_public = (
            request.url.path.startswith("/api/v1/nps/rate/")
            or request.url.path.startswith("/api/v1/lucky-draw/public/")
        )

        # Initialize context vars for this request. in_request_scope=True arms the
        # fail-closed guard in database/scoping.py: any pump-scoped read without a
        # resolved pump now raises instead of returning cross-pump rows.
        pump_token = active_pump_id.set(None)
        scope_token = in_request_scope.set(not is_public)

        if x_pump_uuid and not is_public:
            db = SessionLocal()
            try:
                # Resolve the pump UUID -> integer id. Pump is NOT pump-scoped, so
                # this read is safe even though the guard is already armed.
                pump = db.scalar(select(Pump).where(Pump.uuid == x_pump_uuid))
                if pump is not None:
                    # Enforce pump-level access control for authenticated non-ADMIN users.
                    auth_header = request.headers.get("Authorization") or ""
                    if auth_header.startswith("Bearer "):
                        token_str = auth_header[7:].strip()
                        try:
                            payload = jwt.decode(
                                token_str,
                                settings.SECRET_KEY,
                                algorithms=[ALGORITHM],
                            )
                            user_uuid = payload.get("sub")
                        except JWTError:
                            user_uuid = None

                        if user_uuid:
                            user = UserRepository().get_by_uuid(db, user_uuid)
                            if user is not None and user.is_active and user.role != UserRole.ADMIN:
                                allowed_pump_ids = PumpRepository().get_user_pump_ids(db, user.id)
                                if pump.id not in allowed_pump_ids:
                                    return JSONResponse(
                                        status_code=403,
                                        content={"detail": "You do not have access to this pump."},
                                    )

                    active_pump_id.set(pump.id)
            except Exception as exc:
                logger.warning("Pump scoping lookup failed for X-Pump-UUID=%s: %s", x_pump_uuid, exc)
            finally:
                db.close()

        try:
            response = await call_next(request)
            return response
        finally:
            # Always reset context vars on request exit to prevent leakage
            active_pump_id.reset(pump_token)
            in_request_scope.reset(scope_token)
