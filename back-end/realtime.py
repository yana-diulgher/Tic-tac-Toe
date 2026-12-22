"""Thread-safe, in-process WebSocket event broker.

Sockets send only a generic refresh signal. Authoritative data remains behind
the cookie-authenticated HTTP API. One process is required until a shared broker
(e.g. Redis) is introduced.
"""
from queue import Queue, Empty, Full
from threading import Lock
import json


class Hub:
    def __init__(self, max_clients=40, per_identity=4):
        self._lock = Lock()
        self._clients = {}
        self.max_clients = max_clients
        self.per_identity = per_identity

    def subscribe(self, user_id=None, lan_id=None):
        queue = Queue(maxsize=1)  # invalidations can safely coalesce
        with self._lock:
            if len(self._clients) >= self.max_clients or sum(
                1 for u,l in self._clients.values()
                if (user_id is not None and u==user_id) or (lan_id is not None and l==lan_id)
            ) >= self.per_identity:
                return None
            self._clients[queue] = (user_id, lan_id)
        return queue

    def unsubscribe(self, queue):
        with self._lock:
            self._clients.pop(queue, None)

    def publish(self, *, users=(), lan_ids=(), all_social=False):
        users, lan_ids = set(users), set(lan_ids)
        users.discard(None)
        lan_ids.discard(None)
        with self._lock:
            for queue, (user, lan) in self._clients.items():
                if ((all_social and user is not None) or user in users or lan in lan_ids):
                    try:
                        queue.put_nowait(True)
                    except Full:
                        pass


hub = Hub()


def install_socket(app, connect_db):
    from flask import request, session, jsonify
    from flask_sock import Sock
    from simple_websocket import ConnectionClosed

    app.config["SOCK_SERVER_OPTIONS"] = {"ping_interval": 25, "max_message_size": 1024}
    sock = Sock(app)

    @app.before_request
    def check_socket_origin():
        if request.path != "/ws":
            return None
        # Browser WebSockets include Origin. Do not allow other sites to use our
        # signed session cookies to subscribe to events.
        scheme = "https" if request.scheme in ("https", "wss") else "http"
        if request.headers.get("Origin") != f"{scheme}://{request.host}":
            return jsonify(error="Недопустимый источник WebSocket"), 403
        if not session.get("user_id") and not session.get("lan_id"):
            return jsonify(error="Войдите в аккаунт или комнату LAN"), 401

    @sock.route("/ws")
    def socket(ws):
        user_id, lan_id = session.get("user_id"), session.get("lan_id")
        if user_id is not None:
            db = connect_db()
            try:
                if not db.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone():
                    user_id = None
            finally:
                db.close()
        if user_id is None and lan_id is None:
            ws.close(reason=1008, message="Authentication required")
            return
        queue = hub.subscribe(user_id, lan_id)
        if queue is None:
            ws.close(reason=1013, message="Server busy")
            return
        try:
            payload = json.dumps({"type": "refresh"})
            ws.send(payload)  # reconcile state after opening/reconnection
            while ws.connected:
                try:
                    queue.get(timeout=1)
                    ws.send(payload)
                except Empty:
                    pass
                # This channel is server-to-client invalidations only.
                if ws.receive(timeout=0) is not None:
                    ws.close(reason=1008, message="Use the HTTP API for writes")
                    return
        except ConnectionClosed:
            pass
        finally:
            hub.unsubscribe(queue)
