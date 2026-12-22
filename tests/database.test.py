"""Run with python tests/database.test.py. No remote credentials required."""
import os
import sqlite3
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "back-end"))
from database import connect, backend_name, row_factory, PostgresConnection

with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {"DATABASE_URL": ""}):
    path = Path(temp) / "test.sqlite"
    db = connect(path)
    assert backend_name() == "sqlite"
    db.execute("CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE)")
    user = db.execute("INSERT INTO users(username) VALUES(?) RETURNING id", ("Alice",)).fetchone()
    assert user[0] == user["id"] == 1
    db.commit()
    db.close()
    db = connect(path)
    assert dict(db.execute("SELECT username FROM users").fetchone()) == {"username": "Alice"}
    db.close()
print("PASS: SQLite selection, insertion, positional/named rows, persistence")

raw = Mock()
pg = PostgresConnection(raw)
pg.execute("SELECT id FROM users WHERE username=?", ("a?b'%",))
raw.execute.assert_called_once_with("SELECT id FROM users WHERE username=%s", ("a?b'%",))
pg.execute("BEGIN IMMEDIATE")
raw.execute.assert_called_with("SELECT pg_advisory_xact_lock(3541774000)")
pg.commit()
pg.close()
raw.commit.assert_called_once()
raw.close.assert_called_once()
factory = row_factory(SimpleNamespace(description=[SimpleNamespace(name="id"), SimpleNamespace(name="rating")]))
r = factory((3, -5))
assert r[0] == r["id"] == 3
assert dict(r) == {"id": 3, "rating": -5}
print("PASS: PostgreSQL adapter parameter binding, transaction lock, row format (mock)")

fake = SimpleNamespace(connect=Mock(side_effect=RuntimeError("connection failed")))
certs = SimpleNamespace(where=lambda: "/test/ca.pem")
with patch.dict(sys.modules, {"psycopg": fake, "certifi": certs}), patch.dict(os.environ, {"DATABASE_URL": "postgresql://example.invalid/test"}):
    assert backend_name() == "postgresql"
    try:
        connect("must-not-create.sqlite")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Unexpected SQLite fallback")
    assert fake.connect.call_args.kwargs["sslmode"] == "verify-full"
    assert fake.connect.call_args.kwargs["sslrootcert"] == "/test/ca.pem"
assert not Path("must-not-create.sqlite").exists()
print("PASS: remote connection failure does not silently switch to SQLite (mock)")
