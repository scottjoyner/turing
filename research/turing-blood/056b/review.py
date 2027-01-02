import pathlib,json,hashlib,struct,zlib,itertools,collections
p=pathlib.Path.cwd(); d=p/'inputs'
def strict(b):
 def pairs(xs):
  out={}
  for k,v in xs:
   if k in out:raise ValueError('duplicate key')
   out[k]=v
  return out
 return json.loads(b,object_pairs_hook=pairs,parse_constant=lambda s:(_ for _ in ()).throw(ValueError(s)))
def sha(b):return hashlib.sha256(b).hexdigest()
def digest(domain,raw):return sha(domain.encode()+b'\0'+raw.encode())
def load(n):return strict((d/n).read_bytes())
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=True)
def rawcheck(obj,field,identity,domain):
 assert digest(domain,obj[field])==obj[identity];return strict(obj[field])
flags=['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized']
reasons=['HISTORICAL_EVIDENCE_ONLY','NO_INDEPENDENT_OPERATIONAL_AUTHORITY','NO_TRUSTED_OPERATIONAL_CLOCK','NO_FRESH_AUTHENTICATED_CAPACITY','SHARED_POOL_UNQUALIFIED','NO_DISPATCH_CONTRACT']
def hold(x,fs=flags):assert x['admission']=='HOLD' and all(x[k] is False for k in fs)
q=load('reconciliation.json');rec=rawcheck(q,'receipt_raw','identity','turing/provenance-reconciliation/v1')
hold(rec,['capacity_reserved','execution_authorized','verdict_reuse_authorized'])
assert rec['historical_correspondence'] is True and rec['shared_physical_pool'] is False and rec['independent_operational_custody'] is False
plan=load('planning.json');cons=load('consumption.json');bind=load('bindings.json');assert len(plan['rows'])==len(cons['rows'])==len(bind)==3
hold_fields=0
for i,(a,b,c) in enumerate(zip(plan['rows'],cons['rows'],bind)):
 req=rawcheck(a,'request_raw','request_id','turing/planning-review-request/v1')
 report=rawcheck(a,'report_raw','report_id','turing/planning-review-report/v1')
 out=rawcheck(b,'raw','identity','turing/planning-consumption/v1')
 assert c==dict(request=a['request_id'],report=a['report_id'],receipt=b['identity'])
 assert req['fixture_only'] is True and report['request']==out['request']==c['request'] and out['report']==c['report']
 assert req['provenance']==report['provenance']==out['review']==rec['review']
 assert out['reconciliation']==q['identity'] and out['historical_correspondence'] is True
 assert req['workload']==report['workload']==out['workload'] and report['requested']==out['requested']==[req[k] for k in ('memory_bytes','cpu_millis','slots')]
 assert report['reasons']==out['reasons']==reasons
 hold(report,flags[:-1]);hold(out);hold_fields+=9
g=load('graph-review.json');gr=rawcheck(g,'review_raw','identity','turing/planning-graph-review/v1');hold(gr);hold_fields+=5
graph=(d/'graph.json').read_bytes();assert sha(graph)==g['snapshot_sha256']
db=strict(graph);ns=db['namespaces']['turing_planning_history']
assert digest('turing/planning-graph-projection/v1',compact(ns))==gr['graph']
assert gr['reconciliation']==q['identity'] and gr['receipts']==[b['receipt'] for b in bind]
assert len(ns['nodes'])==gr['nodes']==10 and len(ns['edges'])==gr['edges']==12
assert ns['nodes']['root']['properties']['reconciliation']==q['identity']
edges={}
for i,(a,b,c) in enumerate(zip(plan['rows'],cons['rows'],bind)):
 for role,raw in [('request',a['request_raw']),('report',a['report_raw']),('receipt',b['raw'])]:
  node=ns['nodes'][f'{role}_{i}'];assert node['properties']['raw']==raw and node['properties']['identity']==c[role]
 edges.update({f'context_{i}':('root',f'receipt_{i}','HAS_CONSUMPTION'),f'request_{i}':(f'receipt_{i}',f'request_{i}','CONSUMES_REQUEST'),f'report_{i}':(f'receipt_{i}',f'report_{i}','CONSUMES_REPORT'),f'binding_{i}':(f'report_{i}',f'request_{i}','REPORTS_REQUEST')})
assert set(edges)==set(ns['edges'])
for k,x in ns['edges'].items():assert (x['from'],x['to'],x['kind'])==edges[k] and x['id']==k and x['weight']==1.0
j=load('journal-review.json');jr=rawcheck(j,'receipt_raw','identity','turing/planning-journal-review/v1');hold(jr,flags[1:]);hold_fields+=4
assert jr['graph_review']==g['identity'] and jr['graph']==gr['graph'] and jr['reconciliation']==q['identity']
s=load('seismic.json')
raw=(d/'planning-a.sgj').read_bytes();assert raw[:6]==b'SGJL1\n' and len(raw)==j['journal_bytes'] and sha(raw)==j['journal_sha256']
assert len(s['journal_copies'])==6 and set(s['journal_copies'])=={'planning-a.sgj','planning-b.sgj',*[f'torn-{i}.sgj' for i in range(4)]}
assert all((d/n).read_bytes()==raw for n in s['journal_copies'])
i=6;frames=[]
while i<len(raw):
 n,=struct.unpack_from('<I',raw,i);i+=4
 assert 0<n<=len(raw)-i-4
 body=raw[i:i+n];i+=n;crc,=struct.unpack_from('<I',raw,i);i+=4
 assert zlib.crc32(body)==crc
 frame=strict(body);frames.append(frame);rev=len(frames);assert frame['revision']==rev
 assert load(f'anchor-{rev}.json')==dict(format_version=1,revision=rev,prefix_len=i,prefix_sha256=sha(raw[:i]))
assert i==len(raw) and len(frames)==2 and jr['anchor']==load('anchor-2.json')
a,b=[f['mutation'] for f in frames]
assert a['op']=='create_namespace' and b['op']=='upsert_batch' and a['name']==b['namespace']=='turing_planning_history'
assert a['representation']==ns['representation_id'] and a['dimension']==ns['dimension']
assert {x['id']:x for x in b['nodes']}==ns['nodes'] and {x['id']:x for x in b['edges']}==ns['edges']
lines=['namespace app','pub fn main() {}'];counts=collections.Counter()
def test(label,seq,fl,rs,shape,fixture,expected):
 n=len(seq);assert n<=4
 args=[n,*seq,*([0]*(4-n)),fl,rs,shape,fixture]
 lines.append(f'test "{label}" {{ assert shared.historical('+','.join(map(str,args))+') == '+str(expected).lower()+' }')
 counts[label.split(' ')[0]]+=1
seen=set();selected_count=0
for row in s['rows']:
 req=rawcheck(row,'request_raw','request_id','turing/seismic-history-request/v1')
 r=rawcheck(row,'receipt_raw','receipt_id','turing/seismic-history-receipt/v1')
 seq=[i+1 for i in range(3) if row['mask']&(1<<i)]
 assert req['schema']=='turing.seismic-history-request.v1' and req['fixture_only'] is True
 assert r['schema']=='turing.seismic-history-receipt.v1' and r['request']==row['request_id']
 assert req['journal_review']==r['journal_review']==j['identity']
 assert all(r[k]==jr[k] for k in ('graph_review','graph','reconciliation','anchor'))
 assert r['reviewed']==[bind[i-1] for i in seq] and req['receipts']==[bind[i-1]['receipt'] for i in seq]
 assert r['worker']=='turing-historical-review' and r['reasons']==reasons;hold(r);hold_fields+=5
 assert row['mask'] not in seen;seen.add(row['mask']);selected_count+=len(seq)
 test(f'actual {row["mask"]}',seq,0,63,1,1,True)
assert seen==set(range(1,8)) and selected_count==12 and s['worker_reviews']==42
for n in range(5):
 for seq in itertools.product(range(1,5),repeat=n):
  valid=0<n<=3 and all(i<=3 for i in seq) and tuple(sorted(set(seq)))==seq
  test('selection '+str(n)+'-'+''.join(map(str,seq)),list(seq),0,63,1,1,valid)
for fl,rs in itertools.product(range(32),range(64)):
 test(f'authority {fl}-{rs}',[1,2,3],fl,rs,1,1,fl==0 and rs==63)
for shape,fixture in itertools.product(range(2),repeat=2):
 test(f'boundary {shape}-{fixture}',[1],0,63,shape,fixture,shape==fixture==1)
(p/'project/app/main.blood').write_text('\n'.join(lines)+'\n')
out=dict(status='PASS',predecessor_manifest_entries=169,domain_hashes=27,graph_nodes=10,graph_edges=12,journal_frames=2,journal_copies=6,seismic_receipts=7,selected_bindings=12,retained_worker_reviews=42,authority_field_checks=hold_fields,test_groups=dict(counts),tests=sum(counts.values()),admission='HOLD',execution_authorized=False)
(p/'evidence/summary.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
