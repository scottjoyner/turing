import hashlib,json,pathlib,sys,collections
p=pathlib.Path(sys.argv[1])
def raw(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).encode()
def sha(v):return hashlib.sha256(v).hexdigest()
def domain(d,v):return sha(d.encode()+b'\0'+raw(v))
b=json.loads((p/'bundle.json').read_bytes());r=json.loads((p/'result.json').read_bytes());q=json.loads((p/'qualification.json').read_bytes());root=domain('turing/inventory/evidence/v1',[sha((p/'bundle.json').read_bytes()),sha((p/'result.json').read_bytes())])
head=domain('turing/inventory/genesis/v1',root);entries={};checks=0
pairs={x['receipt']['receipt']['request_sha256']:x for x in b['pairs']}
lines=(p/'ledger/inventory.jsonl').read_bytes().splitlines()
for i,line in enumerate(lines,1):
 f=json.loads(line);assert raw(f)==line and f['revision']==i and f['previous']==head
 assert f['head']==domain('turing/inventory/frame/v1',[i,head,f['event']]);head=f['head'];checks+=1
 kind,event=next(iter(f['event'].items()))
 if kind=='Submit':
  v=event['proposal'];d=r['decisions'][v['index']];assert d['review']!='hold'
  assert v['decision_sha256']==sha(raw(d)) and v['world_request']==d['world_request_sha256'] and v['world_receipt']==d['world_receipt_sha256']
  pair=pairs[v['world_request']];layout,mode=d['review'].split(':');assert v['catalog']==pair['request']['catalogs'][layout] and v['world']==pair['request']['world'] and v['mode']==mode and v['scope']==d['scope']
  assert v['review_limits']==[d['kernel_memory_review_limit'],d['task_review_limit'],d['service_elapsed_review_limit_ms']]
  assert v['qualified_limits']==[1610612736,0,384,30]
  arms=[json.loads(a['request_raw']) for a in b['arms']];assert all(a['source']==v['source'] for a in arms if a['layout']==layout and a['mode']==mode)
  id=domain('turing/inventory/proposal/v1',[root,v]);assert id not in entries;entries[id]={'proposal':v,'phase':'Awaiting','claim':None,'claimed_at':0,'expires':0}
 elif kind=='Claim':
  x=entries[event['id']];assert x['phase']=='Awaiting' and event['at']<event['expires']<=event['at']+300
  x.update(phase='Claimed',claim=head,claimed_at=event['at'],expires=event['expires'])
 else:
  assert kind=='Finish';x=entries[event['id']];assert x['phase']=='Claimed' and event['claim']==x['claim']
  assert x['claimed_at']<=event['at']<x['expires'] if event['record'] else event['at']>=x['expires']
  x['phase']='Recorded' if event['record'] else 'Interrupted'
s=q['snapshot'];assert s['entries']==entries and s['head']==head and s['revision']==len(lines)==96
assert s['admission']=='HOLD' and not any(s[k] for k in ['execution_authorized','capacity_reserved','source_authenticated'])
out={'status':'PASS','frame_commitments':checks,'proposal_bindings':len(entries),'phase_counts':dict(collections.Counter(x['phase'] for x in entries.values())),'head':head,'ledger_sha256':sha((p/'ledger/inventory.jsonl').read_bytes()),'admission':'HOLD'}
print(json.dumps(out,indent=2))
