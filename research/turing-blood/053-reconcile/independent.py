import json,hashlib,pathlib,sys
p=pathlib.Path(sys.argv[1]); read=lambda n:json.loads((p/n).read_bytes())
def digest(domain,raw):return hashlib.sha256(domain.encode()+b'\0'+raw.encode()).hexdigest()
a,b,r=read('inputs/051.json'),read('inputs/002u.json'),read('qualification.json')
assert a['identity']==digest('turing/composite-research-review/v1',a['receipt_raw'])
assert b['receipt_id']==digest('turing/composite-provenance-receipt/v1',b['receipt_raw'])
assert b['request_id']==digest('turing/composite-provenance-request/v1',b['request_raw'])
assert r['identity']==digest('turing/provenance-reconciliation/v1',r['receipt_raw'])
x,y,q,z=map(json.loads,[a['receipt_raw'],b['receipt_raw'],b['request_raw'],r['receipt_raw']])
checks=[]
for k1,k2 in [('revision','common_revision'),('checkpoints','common_checkpoints'),('journal_head','common_journal'),('projection','common_projection'),('storage','common_storage'),('anchor','common_anchor')]:
 assert x['common'][k1]==y[k2]==z[k2];checks.append(k2)
for k in ('scenario_revision','scenario_scope','scenario_registry','scenario_prefixes','scenario_anchor'):
 assert x[k]==y[k]==z[k];checks.append(k)
assert x['custody_b']==y['scenario_custody']==q['scenario_custody']==z['matched_custody'];checks.append('matched custody')
assert x['custody_a']==z['alternate_custody']!=z['matched_custody'];checks.append('alternate custody')
assert x['scenario_history']==q['scenario_history']==z['scenario_history'];checks.append('scenario history')
assert x['recovered_snapshot_sha256']==z['recovery_snapshot'];checks.append('recovery snapshot')
assert q['common_anchor']==z['common_anchor'] and q['common_storage']==z['common_storage'] and q['scenario_anchor']==z['scenario_anchor'];checks.extend(['request common anchor','request common storage','request scenario anchor'])
assert z['review']==a['identity'] and z['provenance']==b['receipt_id'] and z['request']==b['request_id'];checks.extend(['review identity','provenance identity','request identity'])
assert z['historical_correspondence'] and z['admission']=='HOLD'
for k in ('independent_operational_custody','shared_physical_pool','source_authenticated','capacity_reserved','execution_authorized','verdict_reuse_authorized'):assert z[k] is False
assert len(set(r['controls']))==len(r['controls']) and r['replays']==2
out=dict(status='PASS',domain_hashes=4,field_checks=len(checks),controls=len(r['controls']),replays=r['replays'],identity=r['identity'],admission='HOLD')
(p/'independent.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
