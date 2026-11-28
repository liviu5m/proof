from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from utils import get_current_user_ws

router = APIRouter()

clients: dict[int, WebSocket] = {}


async def send_to_user(user_id: int, data: dict | str):
    ws = clients.get(user_id)
    if ws is not None:
        if isinstance(data, str):
            await ws.send_text(data)
        else:
            await ws.send_json(data)


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    user_id = get_current_user_ws(websocket)
    if not user_id:
        await websocket.close(code=1008, reason="user_id required")
        return

    await websocket.accept()
    clients[user_id] = websocket

    try:
        while True:
            msg = await websocket.receive_text()
            print(msg)
    except WebSocketDisconnect:
        pass
    finally:
        if clients.get(user_id) is websocket:
            del clients[user_id]
