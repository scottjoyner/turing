import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from census_observation import digest
from census_store import GraphStore
from test_census_graph import fixture, graph


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'fixture.sqlite3'
        self.store = GraphStore(self.path)

    def retain(self, f):
        return self.store.retain(*f[:3], **f[3])

    def count(self):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute('SELECT COUNT(*) FROM graphs').fetchone()[0]

    def test_restart_and_idempotence(self):
        f = fixture()
        pin = self.retain(f)
        self.assertEqual(pin, digest(graph(f)))
        self.assertEqual(self.retain(f), pin)
        self.assertEqual(self.count(), 1)
        self.assertEqual(GraphStore(self.path).load(pin), graph(f))

    def test_distinct_reports_retained(self):
        a, b = fixture(), fixture(path='two.png')
        p, q = self.retain(a), self.retain(b)
        self.assertNotEqual(p, q)
        self.assertEqual(self.count(), 2)
        self.assertEqual(self.store.load(p), graph(a))
        self.assertEqual(self.store.load(q), graph(b))

    def test_invalid_observation_not_written(self):
        f = fixture()
        with self.assertRaises(ValueError):
            self.store.retain(*f[:3], **(f[3] | {'evidence_pin': '0'*64}))
        self.assertEqual(self.count(), 0)

    def test_corrupt_row_refused_without_repair(self):
        f = fixture()
        pin = self.retain(f)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('UPDATE graphs SET wire=? WHERE pin=?', (b'broken', pin))
        with self.assertRaises(ValueError):
            GraphStore(self.path).load(pin)
        with self.assertRaises(ValueError):
            self.retain(f)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute('SELECT wire FROM graphs').fetchone()[0], b'broken')

    def test_capacity_and_missing_pin(self):
        with patch('census_store.MAX_RECORDS', 1):
            pin = self.retain(fixture())
            with self.assertRaises(ValueError):
                self.retain(fixture(path='two.png'))
            self.assertEqual(self.retain(fixture()), pin)
        self.assertEqual(self.count(), 1)
        with self.assertRaises(ValueError):
            self.store.load('0'*64)

    def test_transaction_abort(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("CREATE TRIGGER abort_fixture BEFORE INSERT ON graphs BEGIN SELECT RAISE(ABORT, 'fixture abort'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.retain(fixture())
        self.assertEqual(self.count(), 0)


if __name__ == '__main__':
    unittest.main()
