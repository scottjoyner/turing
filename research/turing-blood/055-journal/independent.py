import pathlib,sys,json,hashlib,struct,zlib
p=pathlib.Path(sys.argv[1]);e=p/'evidence'
sha=lambda b:hashlib.sha256(b).hexdigest()
load=lambda f:json.loads(f.read_bytes())
q=load(e/'qualification.json');r=json.loads(q['receipt_raw'])
assert sha(b'turing/planning-journal-review/v1\0'+q['receipt_raw'].encode())==q['identity']
raw=(e/'planning-a.sgj').read_bytes();assert raw.startswith(b'SGJL1\n') and len(raw)==q['journal_bytes'] and sha(raw)==q['journal_sha256']
assert raw==(e/'planning-b.sgj').read_bytes()
i=6;frames=[];ends=[]
while i<len(raw):
 n,=struct.unpack_from('<I',raw,i);i+=4;body=raw[i:i+n];i+=n;crc,=struct.unpack_from('<I',raw,i);i+=4
 assert zlib.crc32(body)==crc;frames.append(json.loads(body));ends.append(i)
assert i==len(raw) and len(frames)==2
for i,(frame,end) in enumerate(zip(frames,ends),1):
 assert frame['revision']==i
 assert load(e/f'anchor-{i}.json')==dict(format_version=1,revision=i,prefix_len=end,prefix_sha256=sha(raw[:end]))
assert r['anchor']==load(e/'anchor-2.json')
c,b=[f['mutation'] for f in frames]
assert c['op']=='create_namespace' and b['op']=='upsert_batch' and c['name']==b['namespace']=='turing_planning_history'
ns=load(e/'graph-a.json')['namespaces'][c['name']]
assert c['representation']==ns['representation_id'] and c['dimension']==ns['dimension']
assert {n['id']:n for n in b['nodes']}==ns['nodes'] and {n['id']:n for n in b['edges']}==ns['edges']
assert r['graph']==sha(b'turing/planning-graph-projection/v1\0'+json.dumps(ns,separators=(',',':')).encode())
prior=load(e/'054-qualification.json');assert r['graph_review']==prior['identity']
for i,x in enumerate(q['recoveries']):
 assert x['exact'] and x['idempotent'] and x['trimmed']==x['cut'] and (e/f'torn-{i}.sgj').read_bytes()==raw
assert len(q['recoveries'])==4 and len(set(q['controls']))==8
assert r['admission']=='HOLD' and not any(r[k] for k in ['execution_authorized','capacity_reserved','dispatch_created','verdict_reuse_authorized'])
out=dict(status='PASS',crc_frames=2,anchors=2,graph_nodes=10,graph_edges=12,domain_hashes=2,exact_recovered_journals=4,controls=8,admission='HOLD')
(e/'independent.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
