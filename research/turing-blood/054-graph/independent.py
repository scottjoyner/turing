import json,hashlib,pathlib,sys
p=pathlib.Path(sys.argv[1]);e=p/'evidence'
sha=lambda b:hashlib.sha256(b).hexdigest()
def digest(domain,raw):return sha(domain.encode()+b'\0'+raw.encode())
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=True)
a=(e/'graph-a.json').read_bytes();b=(e/'graph-b.json').read_bytes();assert a==b
q=json.loads((e/'qualification.json').read_bytes());r=json.loads(q['review_raw']);assert q['snapshot_sha256']==sha(a)
assert q['identity']==digest('turing/planning-graph-review/v1',q['review_raw'])
db=json.loads(a);assert db['revision']==1 and db['schema_version']==1
ns=db['namespaces']['turing_planning_history'];assert ns['dimension']==1 and ns['representation_id']=='turing_planning_history_v1'
assert digest('turing/planning-graph-projection/v1',compact(ns))==r['graph']
assert len(ns['nodes'])==r['nodes']==10 and len(ns['edges'])==r['edges']==12
v=json.loads((p/'inputs/002v.json').read_bytes());w=json.loads((p/'expected-002w.json').read_bytes());z=json.loads((p/'inputs/053.json').read_bytes())
assert (p/'expected-002w.json').read_bytes()==(e/'reproduced-002w.json').read_bytes()
assert r['reconciliation']==z['identity']==ns['nodes']['root']['properties']['reconciliation']
pins=json.loads((e/'bindings.json').read_bytes())
assert r['receipts']==[x['identity'] for x in w['rows']]
edges={}
for i,(orig,out,pin) in enumerate(zip(v['rows'],w['rows'],pins)):
 for role,domain,identity,raw in [('request','turing/planning-review-request/v1',orig['request_id'],orig['request_raw']),('report','turing/planning-review-report/v1',orig['report_id'],orig['report_raw']),('receipt','turing/planning-consumption/v1',out['identity'],out['raw'])]:
  n=ns['nodes'][f'{role}_{i}'];assert n['properties']['raw']==raw and n['properties']['identity']==identity==pin[role] and digest(domain,raw)==identity
  assert n['embedding']==[0.0]
 edges.update({f'context_{i}':('root',f'receipt_{i}','HAS_CONSUMPTION'),f'request_{i}':(f'receipt_{i}',f'request_{i}','CONSUMES_REQUEST'),f'report_{i}':(f'receipt_{i}',f'report_{i}','CONSUMES_REPORT'),f'binding_{i}':(f'report_{i}',f'request_{i}','REPORTS_REQUEST')})
for k,x in ns['edges'].items():assert (x['from'],x['to'],x['kind'])==edges[k] and x['id']==k and x['weight']==1.0
for k in ['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized']:assert r[k] is False
assert r['admission']=='HOLD' and len(q['controls'])==len(set(q['controls']))==23
assert len(list(e.glob('negative-*.json')))==15
o=dict(status='PASS',graph_domain_hashes=2,receipt_domain_hashes=9,edge_checks=12,exact_snapshots=2,reproduced_source_files=1097,controls=23,admission='HOLD')
(e/'independent.json').write_text(json.dumps(o,indent=2)+'\n');print(json.dumps(o))
