import hashlib,json,pathlib,struct,sys
p=pathlib.Path(sys.argv[1])
sha=lambda x:hashlib.sha256(x).hexdigest()
def H(b):return hashlib.sha256(b).digest()
def domain(d,raw):return sha(d.encode()+b'\0'+raw.encode())
old=json.loads((p/'evidence/056-qualification.json').read_bytes());new=json.loads((p/'evidence/qualification.json').read_bytes())
assert old['status']==new['status']=='PASS' and new['native_reviews']==new['dual_replays']==42 and new['refusals']==63
assert old['admission']==new['admission']=='HOLD' and len(old['rows'])==len(new['rows'])==7
anchor=json.loads((p/'evidence/anchor-2.json').read_bytes())
plan_ids=set();provenance_ids=set();selection_checks=0
reasons=['HISTORICAL_EVIDENCE_ONLY','NO_INDEPENDENT_OPERATIONAL_AUTHORITY','NO_TRUSTED_OPERATIONAL_CLOCK','NO_FRESH_AUTHENTICATED_CAPACITY','SHARED_POOL_UNQUALIFIED','NO_DISPATCH_CONTRACT']
flags=['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized']
for oldrow,row in zip(old['rows'],new['rows']):
 assert oldrow['mask']==row['mask']
 a,b,q,r=map(json.loads,[oldrow['request_raw'],oldrow['receipt_raw'],row['request_raw'],row['receipt_raw']])
 for item,label in [(oldrow,'seismic'),(row,'strata')]:
  for field in ('request','receipt'):
   assert domain(f'turing/{label}-history-{field}/v1',item[field+'_raw'])==item[field+'_id']
 assert q==dict(schema='turing.strata-history-request.v1',seismic_request=oldrow['request_id'],seismic_receipt=oldrow['receipt_id'],journal_review=b['journal_review'],fixture_only=True)
 assert r['schema']=='turing.strata-history-receipt.v1' and r['request']==row['request_id']
 for field in ('seismic_request','seismic_receipt','journal_review'):assert r[field]==q[field]
 for field in ('graph','reconciliation'):assert r[field]==b[field]
 assert r['reviewed']==a['receipts']==[v['receipt'] for v in b['reviewed']];selection_checks+=len(r['reviewed'])
 assert b['anchor']==anchor and b['admission']==r['admission']=='HOLD' and b['reasons']==r['reasons']==reasons and all(b[k] is r[k] is False for k in flags)
 assert r['checks']==[True]*3 and r['verification']=='DualEvaluation'
 # Independent reconstruction of native pinned source fingerprint, exact order and integer encoding.
 raw=b'magnitude.strata.pinned-sources.v1\0'+bytes.fromhex(r['plan'])+struct.pack('<QQ',1,6)
 for i,n in enumerate([len(r['reviewed']),len(a['receipts']),0,0,6,6],1):
  raw+=struct.pack('<I',i)+H(f"turing/strata-history/source/v1:{q['seismic_request']}:{i}".encode())+struct.pack('<Q',1)+H(anchor['prefix_sha256'].encode())+H(f"{q['seismic_receipt']}:{q['journal_review']}:{i}:{n}".encode())+b'\1'+struct.pack('<q',n)
 assert sha(raw)==r['pinned_sources']
 for field in ('plan','pinned_sources','input_sha256','output_sha256'):assert len(bytes.fromhex(r[field]))==32
 plan_ids.add(r['plan']);provenance_ids.add(r['pinned_sources'])
assert len(plan_ids)==1 and len(provenance_ids)==7
for name in old['journal_copies']:
 assert sha((p/'evidence'/name).read_bytes())==anchor['prefix_sha256']
out=dict(status='PASS',domain_hashes=28,pinned_source_fingerprints=7,selection_bindings=selection_checks,distinct_provenance_ids=len(provenance_ids),shared_plan_ids=len(plan_ids),journal_copies=6,admission='HOLD',execution_authorized=False)
(p/'evidence/independent.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
