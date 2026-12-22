import json, secrets, sqlite3, base64, binascii, time
from flask import Blueprint, request, session, jsonify
from realtime import hub

bp = Blueprint("online", __name__)
SCHEMA = """CREATE TABLE IF NOT EXISTS avatars(user_id INTEGER PRIMARY KEY, image TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, body TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, host INTEGER NOT NULL, guest INTEGER, private INTEGER NOT NULL, ranked INTEGER NOT NULL, ready_x INTEGER DEFAULT 0, ready_o INTEGER DEFAULT 0, board TEXT DEFAULT '["","","","","","","","",""]', turn TEXT DEFAULT 'X', result TEXT, started INTEGER DEFAULT 0, closed INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS friendships(a INTEGER,b INTEGER, accepted INTEGER DEFAULT 0, PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, sender INTEGER, recipient INTEGER, room TEXT, body TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY, room TEXT, x INTEGER,o INTEGER,result TEXT,ranked INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS matches_room_result ON matches(room,result);
CREATE TABLE IF NOT EXISTS points(match_id INTEGER,user_id INTEGER,delta INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(match_id,user_id));
CREATE TABLE IF NOT EXISTS presence(user_id INTEGER PRIMARY KEY, last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS unread_messages(message_id INTEGER PRIMARY KEY, recipient INTEGER NOT NULL, sender INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS unread_messages_recipient ON unread_messages(recipient,sender,message_id);
CREATE INDEX IF NOT EXISTS chat_direct_sender ON chat(sender,recipient,id) WHERE room IS NULL;
CREATE INDEX IF NOT EXISTS chat_direct_recipient ON chat(recipient,sender,id) WHERE room IS NULL;"""
LINES = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)


def install(app, connect):
    @bp.route("/api/social/<action>", methods=["GET", "POST"])
    def api(action):
        uid = session.get("user_id")
        if not uid:
            return jsonify(error="Войдите в аккаунт"), 401
        d = request.get_json(silent=True) if request.method == "POST" else request.args
        if not hasattr(d, "get"):
            return jsonify(error="Неверные данные"), 400
        writes = {
            "create",
            "join",
            "ready",
            "move",
            "rematch",
            "leave",
            "friend",
            "accept",
            "remove",
            "send",
            "invite",
            "avatar",
            "notification_delete",
            "reject",
            "read",
            "presence",
        }
        if action in writes and request.method != "POST":
            return jsonify(error="POST required"), 405
        db = connect()

        def rows(q, p=()):
            return [dict(r) for r in db.execute(q, p)]

        def fail(msg):
            return jsonify(error=msg), 400

        def ok(**kw):
            db.commit()
            if action in writes and action != "presence":
                users = {uid}
                # Never broadcast private chat or friend activity.
                if action in {"friend", "accept", "reject", "remove", "invite"} or (action == "send" and not d.get("room")):
                    try:
                        users.add(int(d.get("user", 0)))
                    except (ValueError, TypeError, OverflowError):
                        pass
                room_code = d.get("room") if action == "send" else (kw.get("code") or d.get("code") or d.get("room"))
                game_actions = {"create", "join", "ready", "move", "rematch", "leave", "invite", "send"}
                room_row = None
                if action in game_actions and isinstance(room_code, str):
                    room_row = db.execute("SELECT host,guest,result,ranked,private FROM rooms WHERE code=?", (room_code.upper(),)).fetchone()
                    if room_row and uid in (room_row["host"], room_row["guest"]):
                        users.update((room_row["host"], room_row["guest"]))
                    else:
                        room_row = None
                public_change = room_row is not None and (
                    (action in {"create", "join", "leave"} and not room_row["private"]) or
                    (action == "move" and room_row["result"] and room_row["ranked"])
                )
                hub.publish(users=users, all_social=bool(public_change))
            return jsonify(**kw)

        def friend(v):
            return db.execute(
                "SELECT 1 FROM friendships WHERE accepted=1 AND ((a=? AND b=?) OR (a=? AND b=?))",
                (uid, v, v, uid),
            ).fetchone()

        try:
            db.executescript(SCHEMA)
            if action in writes:
                db.execute("BEGIN IMMEDIATE")
            # Existing databases remain compatible; metadata lives in a separate table.
            db.execute(
                "CREATE TABLE IF NOT EXISTS notice_meta(id INTEGER PRIMARY KEY, kind TEXT, sender INTEGER, room TEXT)"
            )
            if not db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
                return fail("Аккаунт не найден")

            def is_online(user_id):
                row = db.execute("SELECT last_seen FROM presence WHERE user_id=?", (user_id,)).fetchone()
                return bool(row and row[0] >= int(time.time()) - 45)

            if action == "presence":
                db.execute("INSERT INTO presence(user_id,last_seen) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen", (uid, int(time.time())))
                return ok()

            if action == "unread":
                return ok(count=db.execute("SELECT COUNT(*) FROM unread_messages WHERE recipient=?", (uid,)).fetchone()[0])

            if action == "conversations":
                # All previous private correspondents plus accepted friends.
                contacts = rows("""
                    WITH peers AS (
                      SELECT recipient AS id FROM chat WHERE sender=? AND room IS NULL AND recipient IS NOT NULL
                      UNION SELECT sender FROM chat WHERE recipient=? AND room IS NULL
                      UNION SELECT CASE WHEN a=? THEN b ELSE a END FROM friendships WHERE accepted=1 AND (a=? OR b=?)
                    ), last AS (
                      SELECT CASE WHEN sender=? THEN recipient ELSE sender END AS id, MAX(chat.id) AS last_id
                      FROM chat WHERE room IS NULL AND (sender=? OR recipient=?) GROUP BY 1
                    ), counts AS (
                      SELECT sender AS id, COUNT(*) AS unread FROM unread_messages WHERE recipient=? GROUP BY sender
                    )
                    SELECT u.id,u.username,avatars.image,COALESCE(counts.unread,0) AS unread,
                           COALESCE(presence.last_seen>=?,0) AS online, last.last_id
                    FROM peers JOIN users u ON u.id=peers.id
                    LEFT JOIN last ON last.id=u.id
                    LEFT JOIN counts ON counts.id=u.id
                    LEFT JOIN presence ON presence.user_id=u.id
                    LEFT JOIN avatars ON avatars.user_id=u.id
                    WHERE u.id!=? ORDER BY unread DESC,last_id DESC,u.username COLLATE NOCASE
                """, (uid,uid,uid,uid,uid,uid,uid,uid,uid,int(time.time())-45,uid))
                return ok(contacts=contacts)

            if action == "read":
                try:
                    other, through = int(d.get("user", 0)), int(d.get("through", 0))
                except (ValueError, TypeError, OverflowError):
                    return fail("Неверные данные")
                if not 0 < other < 2**63 or not 0 < through < 2**63 or other == uid:
                    return fail("Неверные данные")
                db.execute("DELETE FROM unread_messages WHERE recipient=? AND sender=? AND message_id<=?", (uid,other,through))
                return ok()

            def notify(user, body, kind=None, room=None):
                nid = db.execute(
                    "INSERT INTO notifications(user_id,body) VALUES(?,?)", (user, body)
                ).lastrowid
                if kind:
                    db.execute(
                        "INSERT INTO notice_meta VALUES(?,?,?,?)",
                        (nid, kind, uid, room),
                    )

            name = db.execute(
                "SELECT username FROM users WHERE id=?", (uid,)
            ).fetchone()[0]
            if action == "notifications":
                items = rows(
                    "SELECT notifications.*,kind,sender,room FROM notifications LEFT JOIN notice_meta USING(id) WHERE user_id=? ORDER BY id DESC LIMIT 100",
                    (uid,),
                )
                for n in items:
                    if not n["kind"] and n["body"].endswith(
                        " отправил(а) заявку в друзья"
                    ):
                        old = db.execute(
                            "SELECT a FROM friendships JOIN users ON users.id=a WHERE b=? AND accepted=0 AND username=?",
                            (
                                uid,
                                n["body"].removesuffix(" отправил(а) заявку в друзья"),
                            ),
                        ).fetchone()
                        if old:
                            n.update(kind="friend", sender=old[0])
                    if (
                        n["kind"] == "friend"
                        and not db.execute(
                            "SELECT 1 FROM friendships WHERE a=? AND b=? AND accepted=0",
                            (n["sender"], uid),
                        ).fetchone()
                    ):
                        n["kind"] = None
                return ok(items=items)
            if action == "notification_delete":
                db.execute(
                    "DELETE FROM notice_meta WHERE id IN (SELECT id FROM notifications WHERE user_id=? AND id=?)",
                    (uid, d.get("id")),
                )
                db.execute(
                    "DELETE FROM notifications WHERE user_id=? AND id=?",
                    (uid, d.get("id")),
                )
                return ok()
            if action == "avatar":
                image = d.get("image")
                if image == "":
                    db.execute("DELETE FROM avatars WHERE user_id=?", (uid,))
                    return ok()
                if (
                    not isinstance(image, str)
                    or len(image) > 200000
                    or not image.startswith("data:image/jpeg;base64,")
                ):
                    return fail("Выберите изображение до 150 КБ после обработки")
                try:
                    raw = base64.b64decode(image.split(",", 1)[1], validate=True)
                except (ValueError, binascii.Error):
                    return fail("Неверное изображение")
                if not raw.startswith(b"\xff\xd8\xff") or not raw.endswith(b"\xff\xd9"):
                    return fail("Неверное изображение")
                db.execute("INSERT OR REPLACE INTO avatars VALUES(?,?)", (uid, image))
                return ok()
            if action == "profile":
                u = db.execute(
                    "SELECT users.id,username,rating,created_at,image FROM users LEFT JOIN avatars ON users.id=avatars.user_id WHERE users.id=?",
                    (d.get("user", uid),),
                ).fetchone()
                if not u:
                    return fail("Игрок не найден")
                f = db.execute(
                    "SELECT a,accepted FROM friendships WHERE (a=? AND b=?) OR (a=? AND b=?)",
                    (uid, u["id"], u["id"], uid),
                ).fetchone()
                return ok(
                    profile=dict(u) | {"online": is_online(u["id"])},
                    relationship=(
                        "self"
                        if u["id"] == uid
                        else (
                            "friends"
                            if f and f["accepted"]
                            else (
                                "outgoing"
                                if f and f["a"] == uid
                                else "incoming" if f else "none"
                            )
                        )
                    ),
                )
            if action == "list":
                return ok(
                    rooms=rows(
                        "SELECT code,username,ranked FROM rooms JOIN users ON host=users.id WHERE private=0 AND guest IS NULL AND closed=0 ORDER BY rowid DESC LIMIT 100".replace(
                            "ORDER BY rowid", "ORDER BY rooms.rowid"
                        )
                    )
                )
            if action == "create":
                code = secrets.token_hex(4).upper()
                db.execute(
                    "INSERT INTO rooms(code,host,private,ranked) VALUES(?,?,?,?)",
                    (
                        code,
                        uid,
                        int(bool(d.get("private"))),
                        int(bool(d.get("ranked"))),
                    ),
                )
                return ok(code=code)
            if action in {
                "join",
                "room",
                "ready",
                "move",
                "rematch",
                "leave",
                "invite",
            } or (action in {"send", "messages"} and d.get("room")):
                code = str(d.get("code") or d.get("room") or "").upper()
                r = db.execute("SELECT * FROM rooms WHERE code=?", (code,)).fetchone()
                if not r:
                    return fail("Комната не найдена")
                if action == "join" and r["closed"]:
                    return fail("Комната закрыта")
                if action == "join" and uid in (r["host"], r["guest"]):
                    return ok(code=code)
                if action == "join" and uid not in (r["host"], r["guest"]):
                    if r["guest"] or r["closed"]:
                        return fail("Комната недоступна")
                    db.execute("UPDATE rooms SET guest=? WHERE code=?", (uid, code))
                    return ok(code=code)
                if uid not in (r["host"], r["guest"]):
                    return fail("Нет доступа")
                mark = "X" if uid == r["host"] else "O"
                board = json.loads(r["board"])
                if action == "room":
                    # Completed matches are already recorded transactionally.
                    # Count these rows, not the rating points or local storage.
                    score = {"X": 0, "O": 0, "draw": 0}
                    for item in db.execute(
                        "SELECT result, COUNT(*) AS total FROM matches WHERE room=? GROUP BY result",
                        (code,),
                    ):
                        if item["result"] in score:
                            score[item["result"]] = item["total"]
                    return ok(
                        room=dict(r),
                        score=score,
                        mark=mark,
                        names=rows(
                            "SELECT id,username FROM users WHERE id IN (?,?)",
                            (r["host"], r["guest"]),
                        ),
                    )
                if r["closed"] and action not in {"messages", "leave"}:
                    return fail("Комната закрыта")
                if action == "ready":
                    if not r["guest"] or r["started"]:
                        return fail("Ожидайте второго игрока или завершения партии")
                    db.execute(
                        "UPDATE rooms SET ready_" + mark.lower() + "=1 WHERE code=?",
                        (code,),
                    )
                    db.execute(
                        "UPDATE rooms SET started=1 WHERE code=? AND ready_x=1 AND ready_o=1",
                        (code,),
                    )
                    return ok()
                if action == "move":
                    i = d.get("index")
                    if (
                        type(i) != int
                        or not 0 <= i < 9
                        or board[i]
                        or not r["started"]
                        or r["result"]
                        or r["turn"] != mark
                    ):
                        return fail("Недопустимый ход")
                    board[i] = mark
                    result = (
                        mark
                        if any(all(board[j] == mark for j in l) for l in LINES)
                        else "draw" if all(board) else None
                    )
                    db.execute(
                        "UPDATE rooms SET board=?,turn=?,result=? WHERE code=?",
                        (json.dumps(board), "O" if mark == "X" else "X", result, code),
                    )
                    if result:
                        mid = db.execute(
                            "INSERT INTO matches(room,x,o,result,ranked) VALUES(?,?,?,?,?)",
                            (code, r["host"], r["guest"], result, r["ranked"]),
                        ).lastrowid
                        if r["ranked"]:
                            for m, u in [("X", r["host"]), ("O", r["guest"])]:
                                delta = (
                                    3 if result == "draw" else 10 if result == m else -5
                                )
                                db.execute(
                                    "INSERT INTO points(match_id,user_id,delta) VALUES(?,?,?)",
                                    (mid, u, delta),
                                )
                                db.execute(
                                    "UPDATE users SET rating=rating+? WHERE id=?",
                                    (delta, u),
                                )
                    return ok()
                if action == "rematch":
                    if not r["result"]:
                        return fail("Партия не завершена")
                    db.execute(
                        'UPDATE rooms SET board=?,turn="X",result=NULL,started=0,ready_x=0,ready_o=0 WHERE code=?',
                        (json.dumps([""] * 9), code),
                    )
                    return ok()
                if action == "leave":
                    db.execute("UPDATE rooms SET closed=1 WHERE code=?", (code,))
                    return ok()
            if action == "users":
                return ok(
                    users=rows(
                        "SELECT users.id,users.username,avatars.image FROM users LEFT JOIN avatars ON avatars.user_id=users.id WHERE users.id!=? AND (users.username LIKE ? OR CAST(users.id AS TEXT)=?) LIMIT 50",
                        (uid, "%" + str(d.get("q", "")) + "%", str(d.get("q", ""))),
                    )
                )
            if action == "friends":
                return ok(
                    friends=rows(
                        "SELECT users.id,users.username,friendships.accepted,friendships.a,avatars.image FROM friendships JOIN users ON users.id=CASE WHEN friendships.a=? THEN friendships.b ELSE friendships.a END LEFT JOIN avatars ON avatars.user_id=users.id WHERE friendships.a=? OR friendships.b=?",
                        (uid, uid, uid),
                    )
                )
            if action in {
                "friend",
                "accept",
                "reject",
                "remove",
                "send",
                "messages",
                "invite",
            }:
                try:
                    v = int(d.get("user", 0))
                except (ValueError, TypeError):
                    return fail("Неверный ID")
                if action == "friend":
                    if (
                        v == uid
                        or not db.execute(
                            "SELECT 1 FROM users WHERE id=?", (v,)
                        ).fetchone()
                    ):
                        return fail("Неверный игрок")
                    if not db.execute(
                        "SELECT 1 FROM friendships WHERE (a=? AND b=?) OR (a=? AND b=?)",
                        (uid, v, v, uid),
                    ).fetchone():
                        db.execute("INSERT INTO friendships(a,b) VALUES(?,?)", (uid, v))
                        notify(v, name + " отправил(а) заявку в друзья", "friend")
                    return ok()
                if action == "accept":
                    if db.execute(
                        "UPDATE friendships SET accepted=1 WHERE a=? AND b=? AND accepted=0",
                        (v, uid),
                    ).rowcount:
                        notify(v, name + " принял(а) заявку в друзья")
                    return ok()
                if action == "reject":
                    if db.execute(
                        "DELETE FROM friendships WHERE a=? AND b=? AND accepted=0",
                        (v, uid),
                    ).rowcount:
                        notify(v, name + " отклонил(а) заявку в друзья")
                    return ok()
                if action == "remove":
                    db.execute(
                        "DELETE FROM friendships WHERE (a=? AND b=?) OR (a=? AND b=?)",
                        (uid, v, v, uid),
                    )
                    return ok()
                if action == "invite" and (r["guest"] or v == uid):
                    return fail("Комната уже занята или выбран собственный профиль")
                room = code if d.get("room") or action == "invite" else None
                if action == "invite" and not friend(v):
                    return fail("Приглашения в игру — только для друзей")
                if not room:
                    if v == uid or not 0 < v < 2**63 or not db.execute("SELECT 1 FROM users WHERE id=?", (v,)).fetchone():
                        return fail("Игрок не найден")
                if action == "messages":
                    return ok(
                        messages=(
                            rows(
                                "SELECT chat.*,username,CASE WHEN sender=(SELECT host FROM rooms WHERE code=chat.room) THEN 'X' ELSE 'O' END AS mark FROM chat JOIN users ON sender=users.id WHERE room=? ORDER BY chat.id DESC LIMIT 100",
                                (room,),
                            )
                            if room
                            else rows(
                                "SELECT chat.*,username FROM chat JOIN users ON sender=users.id WHERE room IS NULL AND ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) ORDER BY chat.id DESC LIMIT 100",
                                (uid, v, v, uid),
                            )
                        ),
                        online=is_online(v) if not room else False
                    )
                body = (
                    "Приглашение в комнату: " + room
                    if action == "invite"
                    else d.get("body", "")
                )
                if not isinstance(body, str) or not body.strip() or len(body) > 500:
                    return fail("Сообщение: 1–500 символов")
                message_id = db.execute(
                    "INSERT INTO chat(sender,recipient,room,body) VALUES(?,?,?,?)",
                    (
                        uid,
                        v if not room or action == "invite" else None,
                        None if action == "invite" else room,
                        body.strip(),
                    ),
                ).lastrowid
                if action == "invite":
                    notify(v, name + ": приглашение в игру", "invite", room)
                    db.execute("INSERT INTO unread_messages(message_id,recipient,sender) VALUES(?,?,?)", (message_id,v,uid))
                elif not room:
                    db.execute("INSERT INTO unread_messages(message_id,recipient,sender) VALUES(?,?,?)", (message_id,v,uid))
                return ok()
            if action == "rating":
                period = {
                    "day": "date('now')",
                    "week": "date('now','weekday 0','-6 days')",
                    "month": "date('now','start of month')",
                    "all": "'0000-01-01'",
                }.get(d.get("period"), "0000-01-01")
                if period == "0000-01-01":
                    period = "'0000-01-01'"
                if d.get("period") == "week":
                    period = "date('now','-' || ((CAST(strftime('%w','now') AS INTEGER)+6)%7) || ' days')"
                q = (
                    "SELECT users.id,username,COALESCE(SUM(delta),0) AS score FROM users LEFT JOIN points ON users.id=points.user_id AND points.created >= "
                    + period
                )
                p = ()
                if d.get("friends") == "1":
                    q += " WHERE users.id=? OR users.id IN (SELECT CASE WHEN a=? THEN b ELSE a END FROM friendships WHERE accepted=1 AND (a=? OR b=?))"
                    p = (uid, uid, uid, uid)
                return ok(
                    rating=rows(
                        q + " GROUP BY users.id ORDER BY score DESC,users.id LIMIT 100",
                        p,
                    )
                )
            if action == "history":
                return ok(
                    history=rows(
                        """SELECT matches.*, ux.username AS player_x, uo.username AS player_o,
                            CASE WHEN matches.ranked=0 THEN 0 ELSE points.delta END AS rating_delta
                            FROM matches
                            JOIN users ux ON matches.x=ux.id
                            JOIN users uo ON matches.o=uo.id
                            LEFT JOIN points ON points.match_id=matches.id AND points.user_id=?
                            WHERE matches.x=? OR matches.o=?
                            ORDER BY matches.id DESC LIMIT 100""",
                        (uid, uid, uid),
                    )
                )
            return fail("Неизвестное действие")
        finally:
            db.close()

    app.register_blueprint(bp)
