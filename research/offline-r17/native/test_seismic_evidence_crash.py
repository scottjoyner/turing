"""Process-loss tests for historical evidence publication only; never launches Seismic."""
import concurrent.futures
import json
import selectors
import signal
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import seismic_evidence_ledger as ledger

HERE = Path(__file__).resolve()
EVIDENCE = HERE.parent.parent / 'evidence'


def worker(path, operation, phase):
    class ObservedConnection(sqlite3.Connection):
        def commit(self):
            if phase == 'before':
                print('BEFORE_COMMIT', flush=True)
                sys.stdin.read(1)
            super().commit()
            if phase == 'after':
                print('AFTER_COMMIT', flush=True)
                sys.stdin.read(1)

    db = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=rw', uri=True,
                         timeout=5, isolation_level=None, factory=ObservedConnection)
    try:
        db.execute('PRAGMA synchronous=FULL')
        if operation == 'publish':
            result = ledger.reconcile(db, EVIDENCE)
        elif operation == 'register':
            result = ledger.register(db)
        elif operation == 'hold':
            result = ledger.hold(db)
        else:
            raise ValueError('unknown test operation')
        print(json.dumps(result), flush=True)
    finally:
        db.close()


class ProcessLossTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'registry.sqlite3'
        ledger.initialize(self.path)

    def call(self, fn, *args):
        db = ledger.open_registry(self.path)
        try:
            return fn(db, *args)
        finally:
            db.close()

    def row(self):
        db = ledger.open_registry(self.path)
        try:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
            return db.execute('SELECT state,evidence,digest FROM records WHERE id=?', (ledger.identity(),)).fetchone()
        finally:
            db.close()

    def crash(self, op, phase):
        with subprocess.Popen([sys.executable, str(HERE), 'child', str(self.path), op, phase],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as p:
            try:
                with selectors.DefaultSelector() as sel:
                    sel.register(p.stdout, selectors.EVENT_READ)
                    self.assertTrue(sel.select(10), 'child did not reach commit boundary')
                self.assertEqual(p.stdout.readline(), (phase.upper() + '_COMMIT\n').encode())
                p.kill()
                self.assertEqual(p.wait(timeout=5), -signal.SIGKILL)
            finally:
                if p.poll() is None:
                    p.kill()
                    p.wait(timeout=5)

    def test_registration_loss_before_commit(self):
        self.crash('register', 'before')
        self.assertIsNone(self.row())
        self.assertTrue(self.call(ledger.register))

    def test_registration_loss_after_commit(self):
        self.crash('register', 'after')
        self.assertEqual(self.row(), ('PENDING', None, None))
        self.assertFalse(self.call(ledger.register))

    def test_publication_loss_before_commit(self):
        self.call(ledger.register)
        self.crash('publish', 'before')
        self.assertEqual(self.row(), ('PENDING', None, None))
        self.assertEqual(self.call(ledger.reconcile, EVIDENCE)[0], 'PUBLISHED')

    def test_publication_loss_after_commit(self):
        self.call(ledger.register)
        self.crash('publish', 'after')
        payload = ledger.bundle(EVIDENCE)
        self.assertEqual(self.row(), ('VERIFIED', payload, ledger.sha(payload)))
        self.assertEqual(self.call(ledger.reconcile, EVIDENCE), ('REPLAY', ledger.sha(payload)))

    def test_hold_loss_before_commit(self):
        self.call(ledger.register)
        self.crash('hold', 'before')
        self.assertEqual(self.row(), ('PENDING', None, None))
        self.assertEqual(self.call(ledger.reconcile, EVIDENCE)[0], 'PUBLISHED')

    def test_hold_loss_after_commit(self):
        self.call(ledger.register)
        self.crash('hold', 'after')
        self.assertEqual(self.row(), ('HOLD', None, None))
        with self.assertRaises(ValueError):
            self.call(ledger.reconcile, EVIDENCE)

    def test_independent_process_publication_race(self):
        self.call(ledger.register)
        def submit(_):
            p = subprocess.run([sys.executable, str(HERE), 'child', str(self.path), 'publish', 'none'],
                               capture_output=True, check=True, timeout=10)
            return json.loads(p.stdout)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(submit, range(12)))
        self.assertEqual(sum(r[0] == 'PUBLISHED' for r in results), 1)
        self.assertEqual(sum(r[0] == 'REPLAY' for r in results), 11)
        payload = ledger.bundle(EVIDENCE)
        self.assertEqual({r[1] for r in results}, {ledger.sha(payload)})
        self.assertEqual(self.row(), ('VERIFIED', payload, ledger.sha(payload)))


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == 'child':
        worker(*sys.argv[2:])
    else:
        unittest.main()
