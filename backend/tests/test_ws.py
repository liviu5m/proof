import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../src")))

import pytest
from fastapi import WebSocketDisconnect

from src.routes import ws as ws_module
from src.routes.ws import send_to_user, websocket_endpoint


class FakeWebSocket:
    def __init__(self, cookies=None, dead=False):
        self.cookies = cookies or {}
        self.dead = dead
        self.accepted = False
        self.closed = None

    async def accept(self):
        self.accepted = True

    async def close(self, code=1000, reason=None):
        self.closed = (code, reason)

    async def receive_text(self):
        raise WebSocketDisconnect()

    async def send_json(self, data):
        if self.dead:
            raise RuntimeError("socket closed")
        return None

    async def send_text(self, data):
        await self.send_json(data)


@pytest.mark.asyncio
async def test_unauthenticated_socket_is_accepted_then_closed_1008(monkeypatch):
    monkeypatch.setattr(ws_module, "get_current_user_ws", lambda ws: None)
    ws = FakeWebSocket()

    await websocket_endpoint(ws)

    assert ws.accepted is True
    assert ws.closed == (1008, "user_id required")


@pytest.mark.asyncio
async def test_new_connection_takes_over_registry_and_cleans_up(monkeypatch):
    monkeypatch.setattr(ws_module, "get_current_user_ws", lambda ws: 7)
    ws_module.clients[7] = FakeWebSocket()
    ws = FakeWebSocket()

    await websocket_endpoint(ws)

    assert 7 not in ws_module.clients  # removed on disconnect


@pytest.mark.asyncio
async def test_send_to_user_drops_dead_socket_and_ignores_unknown_user():
    ws_module.clients[9] = FakeWebSocket(dead=True)

    await send_to_user(9, {"item": 1})
    await send_to_user(42, {"item": 1})

    assert 9 not in ws_module.clients
