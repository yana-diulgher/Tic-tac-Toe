import secrets, json, threading, time
from flask import Blueprint, request, jsonify, session, send_from_directory
from realtime import hub

lan = Blueprint("lan", __name__)
rooms = {}
lock = threading.RLock()
LAN_IDLE_SECONDS = 45
lines = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)


def identity():
    if "lan_id" not in session:
        session["lan_id"] = secrets.token_urlsafe(24)
    return session["lan_id"]


def expired(r):
    now = time.monotonic()
    return now-r["seen_x"]>=LAN_IDLE_SECONDS or (r["o"] is not None and now-r["seen_o"]>=LAN_IDLE_SECONDS)


def close(code,r):
    rooms.pop(code,None)
    hub.publish(lan_ids=(r["x"],r["o"]))


def view(code, r, who):
    return dict(
        code=code,
        board=r["board"],
        turn=r["turn"],
        winner=r["winner"],
        ready=bool(r["o"]),
        mark="X" if who == r["x"] else "O",
        score=r["score"],
    )


@lan.route("/api/lan", methods=["POST"])
def create():
    who = identity()
    with lock:
        for c in list(rooms):
            if expired(rooms[c]) or who in (rooms[c]["x"],rooms[c]["o"]):
                close(c,rooms[c])
        if len(rooms) >= 500:
            return jsonify(error="Слишком много комнат"), 503
        code = secrets.token_hex(3).upper()
        while code in rooms:
            code = secrets.token_hex(3).upper()
        r = dict(
            x=who,
            o=None,
            board=[""] * 9,
            turn="X",
            winner=None,
            score={"X": 0, "O": 0, "draw": 0},
            seen_x=time.monotonic(),
            seen_o=0.0,
        )
        rooms[code] = r
        return jsonify(view(code, r, who))


@lan.route("/api/lan/<code>", methods=["GET", "POST"])
def room(code):
    who = identity()
    code = code.upper()
    with lock:
        r = rooms.get(code)
        if not r:
            return jsonify(error="Комната закрыта"), 404
        if expired(r):
            close(code,r)
            return jsonify(error="Комната закрыта"), 404
        data = request.get_json(silent=True) or {} if request.method == "POST" else {}
        if not isinstance(data, dict):
            return jsonify(error="Неверные данные"), 400
        action = data.get("action")
        if action == "join" and who not in (r["x"], r["o"]) and not r["o"]:
            # Only one browser relay room per identity.
            if any(who in (other["x"],other["o"]) for key,other in rooms.items() if key!=code and not expired(other)):
                return jsonify(error="Сначала выйди из текущей комнаты"), 409
            r["o"] = who
            r["seen_o"] = time.monotonic()
        if who not in (r["x"], r["o"]):
            return jsonify(error="Комната занята или нужно подключиться"), 403
        mark = "X" if who == r["x"] else "O"
        if action == "leave":
            close(code,r)
            return jsonify(left=True)
        r["seen_x" if mark=="X" else "seen_o"] = time.monotonic()
        if action == "move":
            i = data.get("index")
            if (
                type(i) is not int
                or not 0 <= i < 9
                or not r["o"]
                or r["winner"]
                or r["turn"] != mark
                or r["board"][i]
            ):
                return jsonify(error="Недопустимый ход"), 409
            r["board"][i] = mark
            if any(all(r["board"][j] == mark for j in line) for line in lines):
                r["winner"] = mark
            elif all(r["board"]):
                r["winner"] = "draw"
            else:
                r["turn"] = "O" if mark == "X" else "X"
            if r["winner"]:
                r["score"][r["winner"]] += 1
        elif action == "reset":
            if not r["winner"]:
                return jsonify(error="Сначала завершите партию"), 409
            r.update(board=[""] * 9, turn="X", winner=None)
        if request.method == "POST" and action in {"join", "move", "reset"}:
            hub.publish(lan_ids=(r["x"], r["o"]))
        return jsonify(view(code, r, who))
