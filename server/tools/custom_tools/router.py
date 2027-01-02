"""Custom Tools API router."""

from fastapi import APIRouter

router = APIRouter(prefix="/custom-tools", tags=["Custom Tools"])

CUSTOM_TOOL_REGISTRY = [
    {"id": "slice-cutter", "label": "Slice Cutter", "status": "available"},
    {
        "id": "long-screen-shot",
        "label": "Long Screen Shot",
        "status": "available",
        "capture_mode": "desktop",
    },
]


@router.get("/health")
def custom_tools_health():
    return {"status": "ok", "tools": CUSTOM_TOOL_REGISTRY}


@router.get("/registry")
def custom_tools_registry():
    return {"tools": CUSTOM_TOOL_REGISTRY}
