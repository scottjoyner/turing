import pathlib,json,hashlib,sys
p=pathlib.Path(sys.argv[1]);e=p/'evidence'
load=lambda f:json.loads(f.read_bytes())
sha=lambda b:hashlib.sha256(b).hexdigest()
def digest(d,s):return sha(d.encode()+b'\0'+s.encode())
q=load(e/'qualification.json');r=json.loads(q['review_raw'])
assert digest('turing/strata-graph-review/v1',q['review_raw'])==q['identity']
raw=(e/'strata-a.json').read_bytes();assert raw==(e/'strata-b.json').read_bytes() and sha(raw)==q['snapshot_sha256']
db=json.loads(raw);assert db['revision']==1;ns=db['namespaces']['turing_strata_history']
assert digest('turing/strata-graph-projection/v1',json.dumps(ns,separators=(',',':')))==r['graph']
assert len(ns['nodes'])==r['nodes']==32 and len(ns['edges'])==r['edges']==47
a=load(e/'057-qualification.json');b=load(e/'056-qualification.json');pins=load(e/'strata-bindings.json');cons=load(e/'bindings.json')
assert r['receipts']==[x['receipt_id'] for x in a['rows']]
assert r['journal_review']==load(e/'055-qualification.json')['identity']
assert ns['nodes']['root']['properties']==dict(journal_review=r['journal_review'],reconciliation=r['reconciliation'],source_graph=r['source_graph'],admission='HOLD',execution_authorized=False)
for i,c in enumerate(cons):assert ns['nodes'][f'consumption_{i}']['properties']==c
edges={};hashes=0
for m,(x,y,pin) in enumerate(zip(a['rows'],b['rows'],pins),1):
 assert x['mask']==y['mask']==pin['mask']==m
 for role,v,kind,k in [('strata_request',x,'request','request'),('strata_receipt',x,'receipt','receipt'),('seismic_request',y,'request','seismic_request'),('seismic_receipt',y,'receipt','seismic_receipt')]:
  n=ns['nodes'][f'{role}_{m}'];assert n['properties']['raw']==v[kind+'_raw'] and n['properties']['identity']==v[kind+'_id']==pin[k]
  assert digest('turing/'+role.replace('_','-history-')+'/v1',v[kind+'_raw'])==pin[k];hashes+=1
 z=json.loads(x['receipt_raw']);chosen=[c['receipt'] for i,c in enumerate(cons) if m&(1<<i)]
 assert z['reviewed']==chosen and z['admission']=='HOLD'
 assert not any(z[k] for k in ['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized'])
 o=f'strata_receipt_{m}';t=f'strata_request_{m}';so=f'seismic_receipt_{m}';sq=f'seismic_request_{m}'
 edges.update({f'context_{m}':('root',o,'HAS_REVIEW'),f'strata_{m}':(o,t,'REVIEWS_REQUEST'),f'upstream_{m}':(o,so,'USES_SEISMIC'),f'request_{m}':(t,sq,'REFERENCES_REQUEST'),f'seismic_{m}':(so,sq,'REVIEWS_REQUEST')})
 for i in range(3):
  if m&(1<<i):edges[f'selection_{m}_{i}']=(so,f'consumption_{i}','REVIEWS_CONSUMPTION')
assert hashes==28 and len(edges)==47
for k,v in ns['edges'].items():assert (v['from'],v['to'],v['kind'])==edges[k] and v['weight']==1.0 and v['id']==k
assert (e/'planning-a.sgj').read_bytes()==(e/'planning-b.sgj').read_bytes()
assert sha((e/'planning-a.sgj').read_bytes())==load(e/'anchor-2.json')['prefix_sha256']
assert len(set(q['controls']))==17 and len(list(e.glob('negative-*.json')))==12
assert r['admission']=='HOLD' and not any(r[k] for k in ['execution_authorized','capacity_reserved','dispatch_created','verdict_reuse_authorized'])
out=dict(status='PASS',receipt_hashes=hashes,graph_hashes=2,edges=47,selection_edges=12,exact_snapshots=2,controls=17,admission='HOLD')
(e/'independent.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
