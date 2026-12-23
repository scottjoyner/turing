#!/usr/bin/env python3
"""Bounded concurrent writer/restart/fail-closed checks on nonproduction state."""
import multiprocessing as mp
import sqlite3
import tempfile
from pathlib import Path
from sqlite_generation_host import connect, high_water, compare_and_advance, Conflict

def contender(path, q):
    db=connect(path)
    try:
        compare_and_advance(db,"test-issuer","renderer","world-a",0,1)
        q.put("accepted")
    except Conflict:
        q.put("conflict")
    finally: db.close()

def run():
    with tempfile.TemporaryDirectory(prefix="turing-002j-") as d:
        path=str(Path(d)/"state.db")
        db=connect(path)
        assert high_water(db,"test-issuer","renderer","world-a")==0
        db.close()
        q=mp.Queue()
        ps=[mp.Process(target=contender,args=(path,q)) for _ in range(12)]
        for p in ps:p.start()
        for p in ps:p.join(15);assert p.exitcode==0
        outcomes=[q.get(timeout=5) for _ in ps]
        assert outcomes.count("accepted")==1,outcomes
        assert outcomes.count("conflict")==11,outcomes
        print("CONCURRENT_WRITERS 1/12 accepted; 11/12 rejected PASS")
        db=connect(path)
        assert high_water(db,"test-issuer","renderer","world-a")==1
        assert high_water(db,"test-issuer","renderer","world-b")==0
        compare_and_advance(db,"test-issuer","renderer","world-b",0,3)
        assert high_water(db,"test-issuer","renderer","world-b")==3
        print("RESTART_AND_IDENTITY_ISOLATION PASS")
        try:compare_and_advance(db,"test-issuer","renderer","world-a",0,2)
        except Conflict:print("STALE_GENERATION_REJECTED PASS")
        else:raise AssertionError("stale generation accepted")
        try:compare_and_advance(db,"test-issuer","renderer","world-a",1,1)
        except ValueError:print("NONINCREASING_REJECTED PASS")
        else:raise AssertionError("nonincreasing accepted")
        db.close()
        with open(path,"wb") as f:f.write(b"not a sqlite database")
        try:
            db=connect(path)
            high_water(db,"test-issuer","renderer","world-a")
        except sqlite3.DatabaseError:print("CORRUPT_STORE_FAIL_CLOSED PASS")
        else:raise AssertionError("corrupt store accepted")
if __name__=="__main__":run()
