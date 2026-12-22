from database import connect, backend_name
import sys
import os
import secrets
import ssl
import sqlite3
import time
from threading import Lock
from limits import Limiter, POLICIES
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
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_for=1)

key_path = BASE_DIR / ".secret_key"
if not os.environ.get("SECRET_KEY") and not key_path.exists():
    key_path.write_text(secrets.token_hex(32))
app.config.update(
    SECRET_KEY=os.environ.get("SECRET_KEY") or key_path.read_text(),
    MAX_CONTENT_LENGTH=256*1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=HTTPS_ENABLED or PUBLIC_HTTPS,
    SESSION_COOKIE_NAME="ttt_secure_session" if HTTPS_ENABLED or PUBLIC_HTTPS else "session",
)


limiter = Limiter()

@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    if PUBLIC_HTTPS:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

@app.errorhandler(413)
def body_too_large(_):
    return jsonify(error="Слишком большой запрос"), 413

@app.errorhandler(500)
def internal_error(_):
    return jsonify(error="Ошибка игрового сервера. Попробуй позже."), 500

def database_unavailable(error):
    app.logger.warning("Database operation unavailable: %s", type(error).__name__)
    return jsonify(error="База данных временно недоступна. Офлайн и LAN работают."), 503

app.register_error_handler(sqlite3.OperationalError, database_unavailable)
try:
    import psycopg
    app.register_error_handler(psycopg.OperationalError, database_unavailable)
except ImportError:
    pass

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
        action = request.path.rsplit("/",1)[-1]
        if request.path in ("/login","/register") or request.path.startswith("/api/social/"):
            policy = POLICIES.get(action)
            if policy:
                actor = session.get("user_id") if action not in ("login","register") else None
                identity = ("user",actor) if actor else ("ip",request.remote_addr or "unknown")
                if not limiter.allow((action,identity), *policy):
                    response = jsonify(error="Слишком много запросов. Подожди немного.")
                    response.headers["Retry-After"] = str(policy[1])
                    return response, 429



# Подключение к SQLite или PostgreSQL (DATABASE_URL).
def connect_db():
    return connect(DB_PATH)


CORE_SCHEMA_SQLITE = """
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

        INSERT INTO session_stats (id) VALUES (1) ON CONFLICT(id) DO NOTHING;
    """
CORE_SCHEMA_POSTGRES = """
        CREATE TABLE IF NOT EXISTS users (
            id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            rating INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
        );

        CREATE TABLE IF NOT EXISTS games (
            id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            player_x_id BIGINT,
            player_o_id BIGINT,
            current_player TEXT NOT NULL DEFAULT 'X',
            winner TEXT,
            is_draw INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL DEFAULT (to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
            FOREIGN KEY (player_x_id) REFERENCES users(id),
            FOREIGN KEY (player_o_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS moves (
            id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            game_id BIGINT NOT NULL,
            move_number INTEGER NOT NULL,
            player TEXT NOT NULL,
            position INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL DEFAULT (to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
            FOREIGN KEY (game_id) REFERENCES games(id)
        );

        CREATE TABLE IF NOT EXISTS session_stats (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            x_wins INTEGER NOT NULL DEFAULT 0,
            draws INTEGER NOT NULL DEFAULT 0,
            o_wins INTEGER NOT NULL DEFAULT 0
        );

        INSERT INTO session_stats (id) VALUES (1) ON CONFLICT(id) DO NOTHING;
    """


def init_db():
    db = connect_db()
    try:
        from online import create_schema

        if getattr(db, "is_postgres", False):
            db.execute("BEGIN IMMEDIATE")
            db.executescript(CORE_SCHEMA_POSTGRES)
        else:
            db.executescript(CORE_SCHEMA_SQLITE)
        create_schema(db)
        db.commit()
    finally:
        db.close()
    print(f"Database initialized: {backend_name()}", flush=True)


# Получение последней партии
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
            VALUES (?, ?) ON CONFLICT(username) DO NOTHING RETURNING id
        """,
            (username, generate_password_hash(password)),
        )
        inserted = cursor.fetchone()
        if inserted is None:
            db.rollback()
            return jsonify({"error": "Пользователь с таким именем уже существует"}), 409
        db.commit()
        user = db.execute(
            """
            SELECT id, username, rating
            FROM users
            WHERE id = ?
        """,
            (inserted[0],),
        ).fetchone()
        session.clear()
        session["user_id"] = user["id"]
        return (
            jsonify({"message": "Регистрация прошла успешно", "profile": dict(user)}),
            201,
        )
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


from realtime import install_socket

install_socket(app, connect_db)

_health_lock = Lock()
_health_checked = 0.0
_health_value = False

def database_ready():
    global _health_checked, _health_value
    with _health_lock:
        if _health_checked and time.monotonic()-_health_checked<3:
            return _health_value
        db = None
        try:
            db = connect(DB_PATH, timeout=3)
            if getattr(db,"is_postgres",False):
                db.execute("SET LOCAL statement_timeout = 2500")
            db.execute("SELECT id FROM users LIMIT 1").fetchone()
            _health_value = True
        except Exception:
            _health_value = False
        finally:
            if db is not None:
                db.close()
            _health_checked = time.monotonic()
        return _health_value

@app.get("/api/health")
def health():
    ready=database_ready()
    return jsonify(app="Tic-Tac-Toe", secure=request.is_secure, ready=ready,
                   startup=os.environ.get("TTT_STARTUP_ID", ""), database=backend_name()), 200 if ready else 503

@app.get("/api/db-health")
def db_health():
    ready=database_ready()
    return jsonify(database=backend_name(), connected=ready), 200 if ready else 503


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
