import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from src.utils import get_current_user_ws

router = APIRouter()

clients: dict[int, WebSocket] = {}
_background: set[asyncio.Task] = set()


def spawn(coro) -> asyncio.Task:
    """Start a background task and keep a strong reference so it is not GC'd."""
    task = asyncio.create_task(coro)
    _background.add(task)
    task.add_done_callback(_background.discard)
    return task


async def send_to_user(user_id: int, data: dict | str):
    ws = clients.get(user_id)
    if ws is None:
        return
    try:
        if isinstance(data, str):
            await ws.send_text(data)
        else:
            await ws.send_json(data)
    except Exception:
        if clients.get(user_id) is ws:
            del clients[user_id]


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()

    user_id = get_current_user_ws(websocket)
    if not user_id:
        await websocket.close(code=1008, reason="user_id required")
        return

    clients[user_id] = websocket

    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        if clients.get(user_id) is websocket:
            del clients[user_id]
