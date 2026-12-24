from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # -------------------------------
    # Application
    # -------------------------------
    APP_NAME: str = "PumpLedger API"
    APP_VERSION: str = "1.0.0"
    APP_DESCRIPTION: str = "AI Powered Petrol Pump Management System"
    
    DEBUG: bool = False
    AI_PROVIDER: str = "gemini"
    GEMINI_MODEL: str = "gemini-2.5-flash"
    # -------------------------------
    # Server
    # -------------------------------
    HOST: str = "127.0.0.1"
    PORT: int = 8000

    # -------------------------------
    # Database
    # -------------------------------
    # Postgres by default. The real connection string comes from `.env`
    # (prod = Neon). This local default is only a fallback so the app fails
    # loudly against a missing/unreachable Postgres rather than silently
    # writing to a throwaway SQLite file. Override via DATABASE_URL in .env.
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/pumpledger"

    # -------------------------------
    # AI Keys
    # -------------------------------
    GOOGLE_API_KEY: str = ""
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "openrouter/free"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "meta-llama/llama-4-scout-17b-16e-instruct"

    # -------------------------------
    # Cloudflare R2 Storage
    # -------------------------------
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = ""
    R2_PUBLIC_URL: str = ""

    # -------------------------------
    # Security
    # -------------------------------
    SECRET_KEY: str = "CHANGE_THIS_IN_PRODUCTION"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
        extra="ignore",
    )

    # -------------------------------
# Default Admin
# -------------------------------

    DEFAULT_ADMIN_USERNAME: str = "admin"
    DEFAULT_ADMIN_PASSWORD: str = "admin123"
    DEFAULT_ADMIN_FULL_NAME: str = "Administrator"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
