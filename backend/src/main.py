import uuid

from dotenv import load_dotenv
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware

from src.config import settings
from src.db import check_db_connection
from src.deps import get_llm_provider
from src.logs import request_id as request_id_var
from src.logs import setup as setup_logging
from src.routes.auth import router as authRouter
from src.routes.datasets import router as datasetsRouter
from src.routes.models import router as modelsRouter
from src.routes.prompts import router as promptsRouter
from src.routes.provider_credentials import router as providerCredentialsRouter
from src.routes.runs import router as runsRouter
from src.routes.user import router as userRouter
from src.routes.ws import router as wsRouter
from src.storage import get_storage

load_dotenv()

setup_logging()

app = FastAPI(
    title="Proof API",
    version="0.1.0",
    description=(
        "Dataset-driven LLM evaluation: prompts, test runs, judging, "
        "side-by-side comparison, usage and cost tracking."
    ),
    openapi_tags=[
        {"name": "auth", "description": "Registration, login, tokens, OAuth."},
        {"name": "user", "description": "Profile, password and provider API keys."},
        {"name": "datasets", "description": "CSV upload and dataset management."},
        {"name": "runs", "description": "Evaluation runs, results and export."},
        {"name": "prompts", "description": "Prompt and version management."},
        {"name": "models", "description": "Available LLM providers and models."},
        {"name": "ws", "description": "Run progress streaming."},
    ],
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL]
    if settings.FRONTEND_URL
    else ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Content-Security-Policy"] = "default-src 'self'"
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
        return response


app.add_middleware(SecurityHeadersMiddleware)


@app.on_event("startup")
async def validate_config():
    """Fail fast if required config is missing."""
    if not settings.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is required")
    if not settings.DATABASE_URL:
        raise RuntimeError("DATABASE_URL is required")
    if not settings.SECRET_KEY:
        raise RuntimeError("SECRET_KEY is required")
    if not check_db_connection():
        raise RuntimeError("Cannot connect to database. Check DATABASE_URL.")


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    request_id = str(uuid.uuid4())
    request.state.request_id = request_id
    token = request_id_var.set(request_id)
    try:
        response = await call_next(request)
    finally:
        request_id_var.reset(token)
    response.headers["X-Request-ID"] = request_id
    response.headers["Strict-Transport-Security"] = (
        "max-age=31536000; includeSubDomains"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "connect-src 'self' " + str(settings.FRONTEND_URL) + "; "
        "script-src 'self'; "
        "style-src 'self'; "
        "img-src 'self' data:;"
    )
    return response


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        error = detail.get("error", str(detail))
        code = detail.get("code", "http_error")
    else:
        error = str(detail)
        code = "http_error"
    request_id = getattr(request.state, "request_id", "unknown")
    return JSONResponse(
        {
            "error": error,
            "code": code,
            "status": exc.status_code,
            "request_id": request_id,
        },
        status_code=exc.status_code,
        headers=getattr(exc, "headers", None),
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):

    request_id = getattr(request.state, "request_id", "unknown")
    return JSONResponse(
        {
            "error": "Validation error",
            "code": "validation_error",
            "detail": exc.errors(),
            "request_id": request_id,
        },
        status_code=422,
    )


@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):

    request_id = getattr(request.state, "request_id", "unknown")
    return JSONResponse(
        {
            "error": "Internal server error",
            "code": "internal_error",
            "detail": str(exc),
            "request_id": request_id,
        },
        status_code=500,
    )


app.include_router(authRouter, tags=["auth"])
app.include_router(userRouter, tags=["user"])
app.include_router(datasetsRouter, tags=["datasets"])
app.include_router(runsRouter, tags=["runs"])
app.include_router(providerCredentialsRouter, tags=["user"])
app.include_router(modelsRouter, tags=["models"])
app.include_router(promptsRouter, tags=["prompts"])
app.include_router(wsRouter, tags=["ws"])


@app.get("/")
def root():
    return "Hello World"


@app.get("/healthz")
def healthz():
    """Liveness probe: confirms application process is running."""
    return {"status": "ok", "version": "0.1.0"}


@app.get("/readyz")
async def readyz():
    """Readiness probe: verifies DB, storage, and LLM provider reachability."""
    checks = {
        "db": False,
        "storage": False,
        "llm": False,
    }

    try:
        checks["db"] = check_db_connection()
    except Exception:
        checks["db"] = False

    try:
        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            checks["storage"] = await get_storage().health()
        else:
            checks["storage"] = False
    except Exception:
        checks["storage"] = False

    try:
        if settings.GEMINI_API_KEY:
            provider = get_llm_provider("google")
            checks["llm"] = bool(provider and provider.config.api_key)
        else:
            checks["llm"] = False
    except Exception:
        checks["llm"] = False

    all_ready = all(checks.values())

    if not all_ready:
        return JSONResponse(
            status_code=503,
            content={
                "status": "not_ready",
                "version": "0.1.0",
                "services": checks,
            },
        )

    return {
        "status": "ready",
        "version": "0.1.0",
        "services": checks,
    }
