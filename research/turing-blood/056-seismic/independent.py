import json,hashlib,pathlib,sys,itertools
p=pathlib.Path(sys.argv[1]);e=p/'evidence'
sha=lambda b:hashlib.sha256(b).hexdigest()
def digest(domain,raw):return sha(domain.encode()+b'\0'+raw.encode())
load=lambda n:json.loads((e/n).read_bytes())
q=load('qualification.json');prior=load('055-qualification.json');anchor=load('anchor-2.json');pins=load('bindings.json')
r0=json.loads(prior['receipt_raw'])
assert digest('turing/planning-journal-review/v1',prior['receipt_raw'])==prior['identity']
assert r0['anchor']==anchor
assert len(q['journal_copies'])==6 and all(sha((e/n).read_bytes())==anchor['prefix_sha256'] for n in q['journal_copies'])
assert q['worker_reviews']==42 and q['subsets']==len(q['rows'])==7
assert len(q['controls'])==len(set(q['controls']))==16
seen=set();count=0
for x in q['rows']:
 r=json.loads(x['receipt_raw']);req=json.loads(x['request_raw'])
 assert x['request_id']==digest('turing/seismic-history-request/v1',x['request_raw'])
 assert x['receipt_id']==digest('turing/seismic-history-receipt/v1',x['receipt_raw'])
 expected=[b for i,b in enumerate(pins) if x['mask']&(1<<i)]
 assert req['receipts']==[b['receipt'] for b in expected] and r['reviewed']==expected
 assert req['fixture_only'] and req['journal_review']==r['journal_review']==prior['identity'] and r['request']==x['request_id']
 for k in ['graph','graph_review','reconciliation','anchor']:assert r[k]==r0[k]
 assert r['worker']=='turing-historical-review' and r['admission']=='HOLD'
 assert r['reasons']==['HISTORICAL_EVIDENCE_ONLY','NO_INDEPENDENT_OPERATIONAL_AUTHORITY','NO_TRUSTED_OPERATIONAL_CLOCK','NO_FRESH_AUTHENTICATED_CAPACITY','SHARED_POOL_UNQUALIFIED','NO_DISPATCH_CONTRACT']
 assert not any(r[k] for k in ['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized'])
 seen.add(x['mask']);count+=len(expected)
assert seen==set(range(1,8)) and count==12
out=dict(status='PASS',domain_hashes=15,subset_checks=7,binding_checks=12,reason_checks=42,journal_copies=6,controls=16,admission='HOLD')
(e/'independent.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
