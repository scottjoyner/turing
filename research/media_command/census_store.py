"""Bounded SQLite fixture for replay-checked graphs; not SensorGraph storage."""
import sqlite3
from contextlib import closing

from census_graph import _read, project_graph
from census_observation import digest

MAX_RECORDS = 64


class GraphStore:
    """Use only an isolated local fixture database, not an existing live database."""
    def __init__(self, path):
        self.path = path
        with closing(sqlite3.connect(path)) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS graphs (pin TEXT PRIMARY KEY, wire BLOB NOT NULL)')

    def retain(self, artifact, result, observation, **scope):
        raw = project_graph(artifact, result, observation, **scope)
        pin = digest(raw)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT wire FROM graphs WHERE pin=?', (pin,)).fetchone()
            if row is not None:
                _read(row[0], pin)
                if row[0] != raw:
                    raise ValueError('retained graph disagreement')
            else:
                if db.execute('SELECT COUNT(*) FROM graphs').fetchone()[0] >= MAX_RECORDS:
                    raise ValueError('fixture capacity reached')
                db.execute('INSERT INTO graphs VALUES (?,?)', (pin, raw))
        return pin

    def load(self, pin):
        """Check exact wire and independent pin, not underlying evidence or history."""
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute('SELECT wire FROM graphs WHERE pin=?', (pin,)).fetchone()
        if row is None:
            raise ValueError('retained graph unavailable')
        _read(row[0], pin)
        return row[0]
