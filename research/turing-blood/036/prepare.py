import pathlib,json,hashlib
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest()
worlds=['032B','033','033A','034-TWO-DEPTH'];rows=[];sources=[]
for w in worlds:
 d=p/'inputs'/w;raw=(d/'policy-input.json').read_bytes();a=json.loads(raw);r=json.loads((d/'policy-result.json').read_bytes());q=json.loads((d/'qualification.json').read_bytes())
 assert a['schema']=='turing.quality-policy.v1' and len(a['rows'])==32 and not a['execution_authorized'] and not a['source_authenticated']
 assert r['input_sha256']==sha(raw) and len(r['decisions'])==864 and q['status']=='PASS' and not r['execution_authorized']
 sources.append(dict(world=w,input_sha256=sha(raw),result_sha256=sha((d/'policy-result.json').read_bytes()),coverage_sha256=a['coverage_sha256']))
 rows.extend(dict(world=w,**row) for row in a['rows'])
assert len(rows)==128 and len({r['batch'] for r in rows})==128
assert len({r['catalog'] for r in rows})==8
(p/'policy-input.json').write_text(json.dumps(dict(schema='turing.cross-world-quality.v1',rows=rows,sources=sources,execution_authorized=False,source_authenticated=False),separators=(',',':')))
print('128 measured arms, four distinct worlds, 8 catalogs, 4 pinned prior decision reports')
