"""SQLite for local development and PostgreSQL for the public server."""
import os
import sqlite3


def backend_name():
    return "postgresql" if os.environ.get("DATABASE_URL", "").strip() else "sqlite"


class Row(dict):
    """Keep SQLite-style named and positional access for existing API code."""

    def __getitem__(self, key):
        if isinstance(key, int):
            return tuple(self.values())[key]
        return super().__getitem__(key)


def row_factory(cursor):
    names = tuple(column.name for column in (cursor.description or ()))
    return lambda values: Row(zip(names, values))


class PostgresConnection:
    is_postgres = True

    def __init__(self, connection):
        self.connection = connection

    def execute(self, sql, params=()):
        # All SQL is application-owned, with '?' only as parameter markers.
        # Serialize game/social mutations as SQLite's BEGIN IMMEDIATE did.
        if sql.strip().upper() == "BEGIN IMMEDIATE":
            return self.connection.execute("SELECT pg_advisory_xact_lock(3541774000)")
        if params:
            return self.connection.execute(sql.replace("?", "%s"), tuple(params))
        return self.connection.execute(sql)

    def executescript(self, sql):
        # Only used for our static schema; it contains no embedded semicolons.
        for statement in sql.split(";"):
            if statement.strip():
                self.execute(statement)

    def commit(self):
        self.connection.commit()

    def rollback(self):
        self.connection.rollback()

    def close(self):
        self.connection.close()


def connect(path, timeout=5):
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        db = sqlite3.connect(path, timeout=timeout)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        return db

    # Never silently fall back to local SQLite on a remote database error.
    import psycopg
    import certifi

    return PostgresConnection(psycopg.connect(
        url,
        row_factory=row_factory,
        connect_timeout=timeout,
        sslmode="verify-full",
        sslrootcert=certifi.where(),
        # Works with Neon's transaction pooler; no persistent prepared statements.
        prepare_threshold=None,
    ))
