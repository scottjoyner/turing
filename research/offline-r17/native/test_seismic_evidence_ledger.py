import concurrent.futures
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
import seismic_evidence_ledger as ledger

EVIDENCE = Path(__file__).resolve().parent.parent / 'evidence'


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.path = self.root / 'registry.sqlite3'
        ledger.initialize(self.path)

    def call(self, operation, *args):
        db = ledger.open_registry(self.path)
        try:
            return operation(db, *args)
        finally:
            db.close()

    def test_exact_historical_bundle(self):
        self.assertTrue(ledger.bundle(EVIDENCE))

    def test_single_registration(self):
        self.assertTrue(self.call(ledger.register))
        self.assertFalse(self.call(ledger.register))

    def test_concurrent_registration(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: self.call(ledger.register), range(12)))
        self.assertEqual(sum(results), 1)

    def test_concurrent_publication(self):
        self.call(ledger.register)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: self.call(ledger.reconcile, EVIDENCE), range(12)))
        self.assertEqual(sum(x[0] == 'PUBLISHED' for x in results), 1)
        self.assertEqual(len({x[1] for x in results}), 1)

    def test_copied_evidence_path_replay(self):
        self.call(ledger.register)
        original = self.call(ledger.reconcile, EVIDENCE)
        other = self.root / 'other'
        shutil.copytree(EVIDENCE, other)
        self.assertEqual(self.call(ledger.reconcile, other), ('REPLAY', original[1]))

    def test_uncommitted_update_rolls_back(self):
        self.call(ledger.register)
        db = ledger.open_registry(self.path)
        db.execute('BEGIN IMMEDIATE')
        db.execute("UPDATE records SET state='HOLD'")
        db.close()
        self.assertEqual(self.call(ledger.reconcile, EVIDENCE)[0], 'PUBLISHED')

    def test_hold_is_terminal(self):
        self.call(ledger.register)
        self.call(ledger.hold)
        with self.assertRaises(ValueError):
            self.call(ledger.reconcile, EVIDENCE)
        self.assertFalse(self.call(ledger.register))

    def test_unregistered_refusal(self):
        with self.assertRaises(ValueError):
            self.call(ledger.reconcile, EVIDENCE)

    def test_altered_or_missing_receipts(self):
        self.call(ledger.register)
        other = self.root / 'other'
        shutil.copytree(EVIDENCE, other)
        target = other / 'R56D3C-OUTCOME.json'
        target.write_bytes(target.read_bytes() + b' ')
        with self.assertRaises(ValueError):
            self.call(ledger.reconcile, other)
        target.unlink()
        with self.assertRaises(FileNotFoundError):
            self.call(ledger.reconcile, other)
        self.assertEqual(self.call(ledger.reconcile, EVIDENCE)[0], 'PUBLISHED')

    def test_no_implicit_registry_recreation(self):
        with self.assertRaises(ValueError):
            ledger.open_registry(self.root / 'missing.sqlite3')
        self.assertFalse((self.root / 'missing.sqlite3').exists())
        with self.assertRaises(FileExistsError):
            ledger.initialize(self.path)

    def test_corrupt_stored_evidence_refused(self):
        self.call(ledger.register)
        self.call(ledger.reconcile, EVIDENCE)
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE records SET evidence=X'00'")
        with self.assertRaises(ValueError):
            self.call(ledger.reconcile, EVIDENCE)


if __name__ == '__main__':
    unittest.main()
