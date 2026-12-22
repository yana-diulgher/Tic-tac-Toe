import sqlite3
import sys
import os
import secrets
import ssl
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory, session, redirect
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.middleware.proxy_fix import ProxyFix

if getattr(sys, "frozen", False):
    BASE_DIR = Path(os.environ["LOCALAPPDATA"]) / "Tic-Tac-Toe"
    FRONTEND_DIR = Path(sys._MEIPASS) / "front-end"
else:
    BASE_DIR = Path(__file__).resolve().parent
    FRONTEND_DIR = BASE_DIR.parent / "front-end"

if os.environ.get("TTT_DATA_DIR"):
    BASE_DIR = Path(os.environ["TTT_DATA_DIR"]).resolve()
BASE_DIR.mkdir(parents=True, exist_ok=True)

HTML_DIR = FRONTEND_DIR / "html"
DB_PATH = BASE_DIR / "database.sqlite"

HTTPS_ENABLED = os.environ.get("HTTPS") == "1"
PUBLIC_HTTPS = os.environ.get("TTT_PUBLIC_HTTPS") == "1"
TLS_CERT = Path(os.environ.get("TTT_TLS_CERT", str(BASE_DIR / "tls" / "cert.pem")))
TLS_KEY = Path(os.environ.get("TTT_TLS_KEY", str(BASE_DIR / "tls" / "key.pem")))

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")

# Set only behind a trusted reverse proxy, with no direct public backend port.
if PUBLIC_HTTPS:
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1)

key_path = BASE_DIR / ".secret_key"
if not os.environ.get("SECRET_KEY") and not key_path.exists():
    key_path.write_text(secrets.token_hex(32))
app.config.update(
    SECRET_KEY=os.environ.get("SECRET_KEY") or key_path.read_text(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=HTTPS_ENABLED or PUBLIC_HTTPS,
    SESSION_COOKIE_NAME="ttt_secure_session" if HTTPS_ENABLED or PUBLIC_HTTPS else "session",
)


@app.before_request
def protect_auth():
    if request.path in ("/state", "/move", "/back", "/clear"):
        return jsonify(error="Используйте новый игровой режим"), 410
    if request.method == "POST" and (
        request.path in ("/register", "/login", "/logout")
        or request.path.startswith(("/api/lan", "/api/social"))
    ):
        if not request.is_json:
            return jsonify(error="Требуется JSON"), 415
        origin = request.headers.get("Origin")
        if origin and origin.rstrip("/") != request.host_url.rstrip("/"):
            return jsonify(error="Недопустимый источник"), 403


WINNING_COMBINATIONS = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
]


# Подключение к SQLite
def connect_db():
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


# Создание таблиц
def init_db():
    db = connect_db()

    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            rating INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS games (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_x_id INTEGER,
            player_o_id INTEGER,
            current_player TEXT NOT NULL DEFAULT 'X',
            winner TEXT,
            is_draw INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (player_x_id) REFERENCES users(id),
            FOREIGN KEY (player_o_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS moves (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            move_number INTEGER NOT NULL,
            player TEXT NOT NULL,
            position INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (game_id) REFERENCES games(id)
        );

        CREATE TABLE IF NOT EXISTS session_stats (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            x_wins INTEGER NOT NULL DEFAULT 0,
            draws INTEGER NOT NULL DEFAULT 0,
            o_wins INTEGER NOT NULL DEFAULT 0
        );

        INSERT OR IGNORE INTO session_stats (id) VALUES (1);
    """)

    db.commit()
    db.close()


# Получение последней партии
def get_current_game(db):
    game = db.execute("""
        SELECT * FROM games
        ORDER BY id DESC
        LIMIT 1
    """).fetchone()

    if game is None:
        cursor = db.execute("""
            INSERT INTO games (current_player)
            VALUES ('X')
        """)

        game = db.execute(
            """
            SELECT * FROM games WHERE id = ?
        """,
            (cursor.lastrowid,),
        ).fetchone()

    return game


# Получение активных ходов
def get_active_moves(db, game_id):
    return db.execute(
        """
        SELECT id, move_number, player, position
        FROM moves
        WHERE game_id = ? AND status = 'active'
        ORDER BY move_number ASC
    """,
        (game_id,),
    ).fetchall()


# Построение игрового поля
def get_board(moves):
    board = [None] * 9

    for move in moves:
        board[move["position"]] = move["player"]

    return board


# Проверка победителя
def check_winner(board):
    for combo in WINNING_COMBINATIONS:
        a, b, c = combo

        if board[a] is not None and board[a] == board[b] and board[a] == board[c]:
            return board[a]

    return None


# Получение состояния игры
def get_game_state():
    db = connect_db()

    try:
        game = get_current_game(db)
        moves = get_active_moves(db, game["id"])
        stats = db.execute("""
            SELECT x_wins, draws, o_wins
            FROM session_stats
            WHERE id = 1
        """).fetchone()
        db.commit()

        return {
            "gameId": game["id"],
            "moves": [
                {"index": move["position"], "player": move["player"]} for move in moves
            ],
            "currentPlayer": game["current_player"],
            "winner": game["winner"],
            "isDraw": bool(game["is_draw"]),
            "score": {
                "x": stats["x_wins"],
                "draw": stats["draws"],
                "o": stats["o_wins"],
            },
        }
    finally:
        db.close()


# Главная страница
@app.route("/")
def index():
    return redirect("/profile")


# Страница регистрации
@app.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "GET":
        return send_from_directory(HTML_DIR, "register.html")

    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return jsonify(error="Некорректные данные"), 400
    data = payload.get("data") or payload
    if not isinstance(data, dict):
        return jsonify({"error": "Введите имя и пароль"}), 400

    username = data.get("username", "")
    password = data.get("password", "")

    if not isinstance(username, str) or not isinstance(password, str):
        return jsonify({"error": "Введите имя и пароль"}), 400

    username = username.strip()
    if not 3 <= len(username) <= 30:
        return jsonify({"error": "Имя должно содержать от 3 до 30 символов"}), 400
    if not 7 <= len(password) <= 128:
        return jsonify({"error": "Пароль должен содержать от 7 до 128 символов"}), 400

    db = connect_db()
    try:
        cursor = db.execute(
            """
            INSERT INTO users (username, password_hash)
            VALUES (?, ?)
        """,
            (username, generate_password_hash(password)),
        )
        db.commit()
        user = db.execute(
            """
            SELECT id, username, rating
            FROM users
            WHERE id = ?
        """,
            (cursor.lastrowid,),
        ).fetchone()
        session.clear()
        session["user_id"] = user["id"]
        return (
            jsonify({"message": "Регистрация прошла успешно", "profile": dict(user)}),
            201,
        )
    except sqlite3.IntegrityError:
        db.rollback()
        return jsonify({"error": "Пользователь с таким именем уже существует"}), 409
    finally:
        db.close()


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        return redirect("/register?mode=login")
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Некорректные данные"), 400
    username, password = data.get("username"), data.get("password")
    if (
        not isinstance(username, str)
        or not isinstance(password, str)
        or len(password) > 128
    ):
        return jsonify(error="Неверный никнейм или пароль"), 401
    db = connect_db()
    try:
        user = db.execute(
            "SELECT * FROM users WHERE username = ?", (username.strip(),)
        ).fetchone()
        if not user or not check_password_hash(user["password_hash"], password):
            return jsonify(error="Неверный никнейм или пароль"), 401
        session.clear()
        session["user_id"] = user["id"]
        return jsonify(message="Вход выполнен")
    finally:
        db.close()


@app.post("/logout")
def logout():
    session.clear()
    return jsonify(message="Вы вышли")


@app.get("/api/me")
def me():
    db = connect_db()
    try:
        user = db.execute(
            "SELECT id, username, rating, created_at FROM users WHERE id = ?",
            (session.get("user_id"),),
        ).fetchone()
        if not user:
            session.clear()
            return jsonify(error="Войдите в аккаунт"), 401
        return jsonify(profile=dict(user))
    finally:
        db.close()


@app.get("/profile")
def profile_page():
    return send_from_directory(HTML_DIR, "profile.html")


@app.get("/game")
def game_page():
    return send_from_directory(HTML_DIR, "index.html")


# Получить профиль игрока
@app.route("/profile/<int:user_id>", methods=["GET"])
def profile(user_id):
    db = connect_db()
    try:
        user = db.execute(
            """
            SELECT id, username, rating
            FROM users
            WHERE id = ?
        """,
            (user_id,),
        ).fetchone()

        if user is None:
            return jsonify({"error": "Пользователь не найден"}), 404

        return jsonify({"profile": dict(user)})
    finally:
        db.close()


# Получить состояние игры
@app.route("/state", methods=["GET"])
def state():
    return jsonify(get_game_state())


# Сделать ход
@app.route("/move", methods=["POST"])
def move():
    data = request.get_json(silent=True) or {}
    data = data.get("data") or {}

    index = data.get("index")
    player = data.get("player")

    if type(index) is not int or not 0 <= index <= 8:
        return jsonify({"error": "Некорректная ячейка"}), 400

    if player not in ("X", "O"):
        return jsonify({"error": "Некорректный игрок"}), 400

    db = connect_db()

    try:
        db.execute("BEGIN IMMEDIATE")

        game = get_current_game(db)
        moves = get_active_moves(db, game["id"])

        if game["status"] != "active":
            db.rollback()
            return jsonify({"error": "Игра уже завершена"}), 400

        if player != game["current_player"]:
            db.rollback()
            return jsonify({"error": "Сейчас ход другого игрока"}), 400

        board = get_board(moves)

        if board[index] is not None:
            db.rollback()
            return jsonify({"error": "Ячейка уже занята"}), 400

        board[index] = player

        winner = check_winner(board)
        is_draw = winner is None and len(moves) + 1 == 9
        next_player = "O" if player == "X" else "X"

        next_move_number = db.execute(
            """
            SELECT COALESCE(MAX(move_number), 0) + 1
            FROM moves
            WHERE game_id = ?
        """,
            (game["id"],),
        ).fetchone()[0]

        db.execute(
            """
            INSERT INTO moves (
                game_id, move_number, player, position
            )
            VALUES (?, ?, ?, ?)
        """,
            (game["id"], next_move_number, player, index),
        )

        db.execute(
            """
            UPDATE games
            SET current_player = ?,
                winner = ?,
                is_draw = ?,
                status = ?
            WHERE id = ?
        """,
            (
                player if winner else next_player,
                winner,
                int(is_draw),
                "won" if winner else "draw" if is_draw else "active",
                game["id"],
            ),
        )

        if winner == "X":
            db.execute("UPDATE session_stats SET x_wins = x_wins + 1 WHERE id = 1")
        elif winner == "O":
            db.execute("UPDATE session_stats SET o_wins = o_wins + 1 WHERE id = 1")
        elif is_draw:
            db.execute("UPDATE session_stats SET draws = draws + 1 WHERE id = 1")

        db.commit()

        print(f"Ход игрока {player}: {index}")

        return jsonify({"message": "Ход сохранён", "gameState": get_game_state()})

    except Exception as error:
        db.rollback()
        print("Ошибка хода:", error)
        return jsonify({"error": "Ошибка при сохранении хода"}), 500

    finally:
        db.close()


# Отмена последнего хода
@app.route("/back", methods=["DELETE"])
def back():
    db = connect_db()

    try:
        db.execute("BEGIN IMMEDIATE")

        game = get_current_game(db)
        was_finished = game["status"] in ("won", "draw")

        last_move = db.execute(
            """
            SELECT * FROM moves
            WHERE game_id = ? AND status = 'active'
            ORDER BY move_number DESC
            LIMIT 1
        """,
            (game["id"],),
        ).fetchone()

        if last_move is None:
            db.rollback()
            return jsonify({"error": "Нет ходов для отмены"}), 400

        db.execute(
            """
            UPDATE moves
            SET status = 'undone'
            WHERE id = ?
        """,
            (last_move["id"],),
        )

        remaining_moves = get_active_moves(db, game["id"])
        board = get_board(remaining_moves)
        winner = check_winner(board)

        db.execute(
            """
            UPDATE games
            SET current_player = ?,
                winner = ?,
                is_draw = 0,
                status = ?
            WHERE id = ?
        """,
            (last_move["player"], winner, "won" if winner else "active", game["id"]),
        )

        if was_finished and game["winner"] == "X":
            db.execute("""
                UPDATE session_stats
                SET x_wins = MAX(0, x_wins - 1)
                WHERE id = 1
            """)
        elif was_finished and game["winner"] == "O":
            db.execute("""
                UPDATE session_stats
                SET o_wins = MAX(0, o_wins - 1)
                WHERE id = 1
            """)
        elif was_finished and game["is_draw"]:
            db.execute("""
                UPDATE session_stats
                SET draws = MAX(0, draws - 1)
                WHERE id = 1
            """)

        db.commit()

        print(f"Отменён ход игрока {last_move['player']}")

        return jsonify({"message": "Ход отменён", "gameState": get_game_state()})

    except Exception as error:
        db.rollback()
        print("Ошибка отмены:", error)
        return jsonify({"error": "Ошибка при отмене хода"}), 500

    finally:
        db.close()


# Начать новую игру
@app.route("/clear", methods=["DELETE"])
def clear():
    db = connect_db()

    try:
        db.execute("BEGIN IMMEDIATE")

        game = get_current_game(db)

        if game["status"] == "active":
            db.execute(
                """
                UPDATE games
                SET status = 'abandoned'
                WHERE id = ?
            """,
                (game["id"],),
            )

        db.execute("""
            INSERT INTO games (current_player)
            VALUES ('X')
        """)

        db.commit()

        print("Создана новая игра")

        return jsonify({"message": "Новая игра создана", "gameState": get_game_state()})

    except Exception as error:
        db.rollback()
        print("Ошибка перезапуска:", error)
        return jsonify({"error": "Ошибка при создании новой игры"}), 500

    finally:
        db.close()


from realtime import install_socket

install_socket(app, connect_db)

@app.get("/api/health")
def health():
    return jsonify(app="Tic-Tac-Toe", secure=request.is_secure,
                   startup=os.environ.get("TTT_STARTUP_ID", ""))

from online import install

install(app, connect_db)


@app.get("/online")
def online_page():
    if not session.get("user_id"):
        return redirect("/login")
    return send_from_directory(HTML_DIR, "online.html")


from lan import lan

app.register_blueprint(lan)


@app.get("/lan")
def lan_page():
    return send_from_directory(HTML_DIR, "lan.html")


if __name__ == "__main__":
    init_db()
    host = os.environ.get("TTT_HOST", "0.0.0.0")
    context = None
    if HTTPS_ENABLED:
        if not TLS_CERT.is_file() or not TLS_KEY.is_file():
            raise SystemExit("HTTPS: создайте tls/cert.pem и tls/key.pem или задайте TTT_TLS_CERT и TTT_TLS_KEY.")
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(str(TLS_CERT), str(TLS_KEY))
    protocol = "https" if context else "http"
    print(f"Сервер Python запущен: {protocol}://127.0.0.1:4000", flush=True)
    app.run(host=host, port=4000, debug=False, threaded=True, ssl_context=context)
