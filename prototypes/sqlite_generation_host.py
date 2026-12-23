#!/usr/bin/env python3
"""POC 002J: SQLite generation CAS host prototype. Not rollback-resistant."""
import sqlite3
from pathlib import Path

class Conflict(Exception): pass

def connect(path):
    db=sqlite3.connect(str(path),timeout=10,isolation_level=None)
    db.execute("PRAGMA busy_timeout=10000")
    db.execute("PRAGMA synchronous=FULL")
    db.execute("PRAGMA journal_mode=DELETE")
    db.execute("""CREATE TABLE IF NOT EXISTS generations(
      issuer TEXT NOT NULL, component TEXT NOT NULL, audience TEXT NOT NULL,
      generation INTEGER NOT NULL CHECK(generation>=0),
      PRIMARY KEY(issuer,component,audience))""")
    return db

def high_water(db, issuer, component, audience):
    row=db.execute("SELECT generation FROM generations WHERE issuer=? AND component=? AND audience=?",
                   (issuer,component,audience)).fetchone()
    return row[0] if row else 0

def compare_and_advance(db, issuer, component, audience, expected, next_generation):
    if not (0<=expected<next_generation<2**63): raise ValueError("invalid generation")
    db.execute("BEGIN IMMEDIATE")
    try:
        actual=high_water(db,issuer,component,audience)
        if actual!=expected: raise Conflict(f"expected {expected}, actual {actual}")
        db.execute("""INSERT INTO generations VALUES(?,?,?,?)
          ON CONFLICT(issuer,component,audience) DO UPDATE SET generation=excluded.generation""",
          (issuer,component,audience,next_generation))
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise
