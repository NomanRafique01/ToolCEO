"""Custom Tools API router."""

from fastapi import APIRouter

router = APIRouter(prefix="/custom-tools", tags=["Custom Tools"])


@router.get("/health")
def custom_tools_health():
    return {"status": "ok", "tools": []}
