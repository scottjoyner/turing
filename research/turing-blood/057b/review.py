import pathlib,json,hashlib,struct,itertools,collections
p=pathlib.Path.cwd()
def strict(b):
 def pairs(a):
  d={}
  for k,v in a:
   if k in d:raise ValueError('duplicate key')
   d[k]=v
  return d
 return json.loads(b,object_pairs_hook=pairs)
def load(n):return strict((p/'inputs'/n).read_bytes())
def H(b):return hashlib.sha256(b).digest()
def sha(b):return H(b).hex()
def dom(d,r):return sha(d.encode()+b'\0'+r.encode())
def U(n):return struct.pack('<Q',n)
def I(n):return struct.pack('<q',n)
def plan_bytes():
 return b'magnitude.strata.typed-plan.v1\0'+U(9)+b''.join(b'\0'+struct.pack('<I',i) for i in range(1,7))+bytes([3,2,0,1,3,2,2,3,3,2,4,5])+U(3)+bytes([6,7,8])
def bound_packet(v):return b'\x09'+b''.join(b'\x00\x01'+I(n) for n in v)+bytes([3,2,0,1,3,2,2,3,3,2,4,5])
def output(v):
 checks=[v[i]==v[i+1] for i in (0,2,4)]
 return b''.join(b'\x01'+I(n) for n in v)+b''.join(b'\x02'+I(n) for n in checks),checks
def commitments(v,request,receipt,journal,anchor):
 plan=H(plan_bytes());packet=bound_packet(v);out,checks=output(v)
 raw=b'magnitude.strata.pinned-sources.v1\0'+plan+U(1)+U(6)
 for i,n in enumerate(v,1):
  raw+=struct.pack('<I',i)+H(f'turing/strata-history/source/v1:{request}:{i}'.encode())+U(1)+H(anchor.encode())+H(f'{receipt}:{journal}:{i}:{n}'.encode())+b'\x01'+I(n)
 return dict(plan=plan.hex(),pinned_sources=sha(raw),input_sha256=sha(b'magnitude.strata.bound-batch.v1\0'+plan+U(1)+U(len(packet))+packet),output_sha256=sha(out),checks=checks,packet_hex=packet.hex(),output_hex=out.hex())
old=load('seismic.json');new=load('strata.json');anchor=load('anchor-2.json');bindings=load('bindings.json')
assert old['status']==new['status']=='PASS' and new['native_reviews']==new['dual_replays']==42 and new['refusals']==63
assert old['admission']==new['admission']=='HOLD'
assert [r['mask'] for r in old['rows']]==[r['mask'] for r in new['rows']]==list(range(1,8))
assert len(bindings)==3
reasons=['HISTORICAL_EVIDENCE_ONLY','NO_INDEPENDENT_OPERATIONAL_AUTHORITY','NO_TRUSTED_OPERATIONAL_CLOCK','NO_FRESH_AUTHENTICATED_CAPACITY','SHARED_POOL_UNQUALIFIED','NO_DISPATCH_CONTRACT']
flags=['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created','verdict_reuse_authorized']
rows=[];lines=['namespace app','pub fn main() {}'];counts=collections.Counter()
def add(label,v,expected):
 lines.append('test "'+label+'" { assert shared.compare('+','.join(map(str,v))+') == '+str(expected)+' }')
 counts[label.split(' ')[0]]+=1
for a,b in zip(old['rows'],new['rows']):
 sq,sr,q,r=map(strict,[a['request_raw'],a['receipt_raw'],b['request_raw'],b['receipt_raw']])
 for row,kind in [(a,'seismic'),(b,'strata')]:
  for k in ('request','receipt'):assert dom(f'turing/{kind}-history-{k}/v1',row[k+'_raw'])==row[k+'_id']
 assert q==dict(schema='turing.strata-history-request.v1',seismic_request=a['request_id'],seismic_receipt=a['receipt_id'],journal_review=sr['journal_review'],fixture_only=True)
 assert r['schema']=='turing.strata-history-receipt.v1' and r['request']==b['request_id'] and r['verification']=='DualEvaluation'
 for k in ('seismic_request','seismic_receipt','journal_review'):assert r[k]==q[k]
 for k in ('graph','reconciliation'):assert r[k]==sr[k]
 assert sr['anchor']==anchor and sr['reasons']==r['reasons']==reasons
 assert sr['admission']==r['admission']=='HOLD' and all(sr[k] is r[k] is False for k in flags)
 selected=[v for i,v in enumerate(bindings) if a['mask']&(1<<i)]
 assert sr['reviewed']==selected and sq['receipts']==r['reviewed']==[v['receipt'] for v in selected]
 v=[len(selected),len(sq['receipts']),sum(sr[k] for k in flags),0,len(sr['reasons']),len(reasons)]
 k=commitments(v,q['seismic_request'],q['seismic_receipt'],q['journal_review'],anchor['prefix_sha256'])
 for field in ('plan','pinned_sources','input_sha256','output_sha256','checks'):assert r[field]==k[field],(a['mask'],field)
 add('actual '+str(a['mask']),v,7)
 rows.append(dict(mask=a['mask'],source_values=v,request=b['request_id'],receipt=b['receipt_id'],**k))
assert len({r['plan'] for r in rows})==1 and len({r['pinned_sources'] for r in rows})==7
assert len({r['input_sha256'] for r in rows})==len({r['output_sha256'] for r in rows})==3
for a,b in itertools.combinations(rows,2):
 assert (a['input_sha256']==b['input_sha256'])==(a['source_values']==b['source_values'])
 assert (a['output_sha256']==b['output_sha256'])==(a['source_values']==b['source_values'])
 assert a['pinned_sources']!=b['pinned_sources'] and a['receipt']!=b['receipt']
for name in old['journal_copies']:assert sha((p/'inputs'/name).read_bytes())==anchor['prefix_sha256']
# Cross product of bounded cardinalities, authority counts and reason counts.
# These are arithmetic fixture inputs only, not independently valid native receipts.
for a,b,f,r in itertools.product(range(5),range(5),range(6),range(8)):
 v=[a,b,f,0,r,6];mask=int(a==b)+2*int(f==0)+4*int(r==6)
 add(f'grid {a}-{b}-{f}-{r}',v,mask)
# Independent reference operands exercise the actual 3 equalities, not a hardcoded HOLD predicate.
for z,t in itertools.product([0,1,5],[0,1,6,7]):
 v=[2,2,1,z,6,t];add(f'reference {z}-{t}',v,1+2*int(z==1)+4*int(t==6))
(p/'project/app/main.blood').write_text('\n'.join(lines)+'\n')
out=dict(status='PASS',retained_native_reviews=42,retained_native_replays=42,domain_hashes=28,plan_reconstructions=7,input_reconstructions=7,output_reconstructions=7,pinned_source_reconstructions=7,comparison_results=21,distinct_inputs=3,distinct_outputs=3,distinct_provenance=7,identity_pair_checks=21,journals=6,test_groups=dict(counts),tests=sum(counts.values()),admission='HOLD',execution_authorized=False,rows=rows)
(p/'evidence/summary.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps({k:v for k,v in out.items() if k!='rows'}))
