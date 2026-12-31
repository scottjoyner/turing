"""Offline historical evidence registry; never grants admission or launches work."""
import hashlib
import json
import sqlite3
from pathlib import Path

DOMAIN = 'turing.r56d3d.historical-evidence.v1'
NAMES = ('TEST-POLICY', 'RESERVATION', 'EXECUTION', 'OUTCOME', 'INDEPENDENT')
BLOBS = ('f0f8b1ec56fd92c8de8ae1dd92981f8bc7c09fc6',
         '60b7862c2dea6850197de7b9cbe4d57048dc7452',
         '5ac974546c06ef34137a9297736389db33e82a82',
         '69605bbd917473005c444ae2ec96801c737cdd93',
         'f4a7f037de8be522d02143d25f27b28629308996')
SHA256 = ('bcf2a603d42907d641ab29a006d4d2b34d289518cb3f0d5869bd04b7d911e20e',
          '05b93613353fd270ca39c75ff2f8502c4407fa7472ee689713e806a77e0157b4',
          '693de652853905046e64c8d0a9adacc020f1ed7c5678efcc17ce5c19bb240150',
          '23a7243aae08ea305eded2bb8e52d35b4d77105be4191178cfafaaa955926d38',
          '2c749e4ca04b565a1e111017e5bb99a4bc28afd778f4d6ef930d98a1372b2dd8')
WORKER = '51a61545fa518cb33fca38c14e2af7f6f6e3e9dbef75d3f115481b276d19d2a6'
GRAPH = '971f70e0a3f32a96e53902f99f040dcd1b485e5e3e0bff9cc6e4883e6f34c624'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':')).encode()


def identity():
    return sha(canonical([DOMAIN, WORKER, GRAPH, list(zip(NAMES, BLOBS, SHA256))]))


def bundle(evidence):
    data = {}
    for name, pin, strong in zip(NAMES, BLOBS, SHA256):
        path = Path(evidence) / f'R56D3C-{name}.json'
        with path.open('rb') as f:
            raw = f.read(16385)
        require(0 < len(raw) <= 16384, 'receipt size')
        require(hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest() == pin, 'historical Git blob mismatch')
        require(sha(raw) == strong, 'historical SHA-256 mismatch')
        data[name] = raw
    p, a, e, o, i = (json.loads(data[n]) for n in NAMES)
    require(all(x['production_execution_authorized'] is False for x in (p, a, e, o)), 'authority mismatch')
    require(a['fleet_capacity_reserved'] is False and o['admission'] == 'HOLD', 'scope')
    require(a['policy_sha256'] == e['policy_sha256'] == sha(data['TEST-POLICY']), 'policy link')
    require(e['reservation_sha256'] == o['reservation_sha256'] == sha(data['RESERVATION']), 'reservation link')
    require(o['execution_sha256'] == sha(data['EXECUTION']), 'execution link')
    require(e['profile'] == p['profile'] and o['graph_sha256'] == GRAPH, 'context')
    require(o['status'] == i['status'] == 'PASS' and e['results'] == i['assets'], 'independent parity')
    require(sum(x['triangles'] for x in i['assets']) == e['triangles'] == o['triangles'] == 3692, 'triangles')
    require(sum(x['bytes'] for x in i['assets']) == o['asset_bytes'] == 73208, 'bytes')
    return canonical({'job_id': identity(), 'historical_receipts': {k: v.decode() for k, v in data.items()}, 'production_execution_authorized': False})


def initialize(path):
    # Caller chooses a new isolated registry. No implicit recreation on reopen.
    with Path(path).open('xb'):
        pass
    with sqlite3.connect(path) as db:
        db.execute('PRAGMA synchronous=FULL')
        db.execute("CREATE TABLE records (id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('PENDING','VERIFIED','HOLD')), evidence BLOB, digest TEXT)")
        db.execute('PRAGMA user_version=1')


def open_registry(path):
    require(Path(path).is_file(), 'registry missing')
    db = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=rw', uri=True, timeout=5, isolation_level=None)
    db.execute('PRAGMA synchronous=FULL')
    require(db.execute('PRAGMA user_version').fetchone()[0] == 1, 'registry schema')
    return db


def register(db):
    db.execute('BEGIN IMMEDIATE')
    try:
        n = db.execute("INSERT OR IGNORE INTO records(id,state) VALUES(?,'PENDING')", (identity(),)).rowcount
        db.commit()
        return bool(n)
    except BaseException:
        db.rollback()
        raise


def reconcile(db, evidence):
    # Receipt verification only; PENDING never means a worker may start.
    payload = bundle(evidence)
    db.execute('BEGIN IMMEDIATE')
    try:
        row = db.execute('SELECT state,evidence,digest FROM records WHERE id=?', (identity(),)).fetchone()
        require(row is not None, 'unregistered identity')
        if row[0] == 'VERIFIED':
            require(row[1] == payload and row[2] == sha(payload), 'stored evidence mismatch')
            result = 'REPLAY'
        else:
            require(row[0] == 'PENDING', 'held identity')
            require(db.execute("UPDATE records SET state='VERIFIED',evidence=?,digest=? WHERE id=? AND state='PENDING'", (payload, sha(payload), identity())).rowcount == 1, 'transition')
            result = 'PUBLISHED'
        db.commit()
        return result, sha(payload)
    except BaseException:
        db.rollback()
        raise


def hold(db):
    # Explicit fail-closed review disposition, not automatic execution recovery.
    db.execute('BEGIN IMMEDIATE')
    try:
        require(db.execute("UPDATE records SET state='HOLD' WHERE id=? AND state='PENDING'", (identity(),)).rowcount == 1, 'not pending')
        db.commit()
    except BaseException:
        db.rollback()
        raise
