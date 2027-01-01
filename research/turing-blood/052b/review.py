import pathlib,json,hashlib,itertools,copy,re
p=pathlib.Path.cwd()
def strict(raw):
 def obj(pairs):
  d={}
  for k,v in pairs:
   if k in d:raise ValueError('duplicate key')
   d[k]=v
  return d
 return json.loads(raw,object_pairs_hook=obj,parse_constant=lambda v:(_ for _ in ()).throw(ValueError(v)))
def load(n):return strict((p/'inputs'/n).read_bytes())
def digest(domain,raw):return hashlib.sha256(domain.encode()+b'\0'+raw.encode()).hexdigest()
def pin(x):return isinstance(x,str) and re.fullmatch('[0-9a-f]{64}',x) is not None
c=load('composite.json');u=load('provenance.json');v=load('planning.json')
assert c['status']==u['status']==v['status']=='PASS'
r=strict(c['receipt_raw']);q=strict(u['request_raw']);s=strict(u['receipt_raw'])
assert q==u['request'] and s==u['receipt']
assert digest('turing/composite-research-review/v1',c['receipt_raw'])==c['identity']
assert digest('turing/composite-provenance-request/v1',u['request_raw'])==u['request_id']==s['request']
assert digest('turing/composite-provenance-receipt/v1',u['receipt_raw'])==u['receipt_id']
assert r['schema']=='turing.composite-research-review.v1' and s['schema']=='turing.composite-provenance.v1'
pairs=[('common.revision','common_revision'),('common.checkpoints','common_checkpoints'),('common.journal_head','common_journal'),('common.projection','common_projection'),('common.storage','common_storage'),('common.anchor','common_anchor'),('scenario_scope','scenario_scope'),('scenario_history','@scenario_history'),('scenario_anchor','scenario_anchor'),('scenario_registry','scenario_registry'),('scenario_prefixes','scenario_prefixes'),('custody_b','scenario_custody'),('scenario_revision','scenario_revision')]
for a,b in pairs:
 x=r
 for k in a.split('.'):x=x[k]
 assert x==(q[b[1:]] if b.startswith('@') else s[b]),(a,b)
assert r['scenario_checkpoint_count']==38 and r['common']['revision']==96 and r['common']['checkpoints']==13
assert r['custody_a']!=r['custody_b'] and all(pin(r[k]) for k in ('custody_a','custody_b','scenario_prefixes','scenario_scope'))
assert r['alternative_scenarios'] is True and r['distinct_custody_encodings'] is True
assert r['admission']==r['common']['admission']==s['admission']=='HOLD'
for a,keys in [(r,('atomic_cross_store','source_authenticated','capacity_reserved','execution_authorized')),(r['common'],('source_authenticated','capacity_reserved','execution_authorized','independent_operational_custody')),(s,('same_inventory_claim','shared_physical_pool','independent_operational_custody','source_authenticated','execution_authorized','capacity_reserved','verdict_reuse_authorized'))]:
 assert all(a[k] is False for k in keys)
reasons=['HISTORICAL_EVIDENCE_ONLY','NO_INDEPENDENT_OPERATIONAL_AUTHORITY','NO_TRUSTED_OPERATIONAL_CLOCK','NO_FRESH_AUTHENTICATED_CAPACITY','SHARED_POOL_UNQUALIFIED','NO_DISPATCH_CONTRACT']
flags=['capacity_assessed','capacity_reserved','execution_authorized','dispatch_created']
reqkeys={'schema','provenance','workload','memory_bytes','cpu_millis','slots','fixture_only'}
repkeys={'schema','request','provenance','workload','requested','reasons','admission',*flags}
def evaluate(req,rep,reqid):
 return (set(req)==reqkeys and set(rep)==repkeys and req['schema']=='turing.planning-review-request.v1' and rep['schema']=='turing.planning-review-report.v1' and req['provenance']==rep['provenance']==c['identity'] and req['fixture_only'] is True and isinstance(req['workload'],str) and re.fullmatch('[A-Za-z0-9_-]{1,64}',req['workload']) is not None and rep['workload']==req['workload'] and rep['request']==reqid and rep['admission']=='HOLD' and all(rep[k] is False for k in flags) and rep['reasons']==reasons and all(type(req[k]) is int and 1<=req[k]<=m for k,m in [('memory_bytes',51539607552),('cpu_millis',32000),('slots',32)]) and type(rep['requested']) is list and all(type(x) is int for x in rep['requested']) and rep['requested']==[req[k] for k in ('memory_bytes','cpu_millis','slots')])
def args(req,rep,reqid):
 # Project typed shape/identity checks separately from numeric policy and flag/reason checks.
 f=sum(1<<i for i,k in enumerate(flags) if rep[k] is not False)
 m=sum(1<<i for i,k in enumerate(reasons) if k in rep['reasons'])
 shape=int(set(req)==reqkeys and set(rep)==repkeys and req['schema']=='turing.planning-review-request.v1' and rep['schema']=='turing.planning-review-report.v1' and req['provenance']==rep['provenance']==c['identity'] and isinstance(req['workload'],str) and re.fullmatch('[A-Za-z0-9_-]{1,64}',req['workload']) is not None and rep['workload']==req['workload'] and rep['request']==reqid and rep['admission']=='HOLD' and rep['reasons']==[k for k in reasons if k in rep['reasons']] and all(type(req[k]) is int for k in ('memory_bytes','cpu_millis','slots')) and type(rep['requested']) is list and all(type(x) is int for x in rep['requested']) and rep['requested']==[req[k] for k in ('memory_bytes','cpu_millis','slots')])
 return (f,m,shape,int(req['fixture_only'] is True),*[req[k] for k in ('memory_bytes','cpu_millis','slots')])
lines=['namespace app','pub fn main() {}'];counts={}
def test(label,req,rep,rid,expected):
 assert evaluate(req,rep,rid)==expected,label
 a=args(req,rep,rid)
 lines.append('test "'+label+'" { assert shared.historical_report('+','.join(map(str,a))+') == '+str(expected).lower()+' }')
 counts[label.split(' ')[0]]=counts.get(label.split(' ')[0],0)+1
assert v['reports']==len(v['rows'])==3 and v['admission']=='HOLD'
for i,row in enumerate(v['rows']):
 req=strict(row['request_raw']);rep=strict(row['report_raw']);rid=row['request_id']
 assert digest('turing/planning-review-request/v1',row['request_raw'])==rid
 assert digest('turing/planning-review-report/v1',row['report_raw'])==row['report_id']
 test(f'actual {i}',req,rep,rid,True)
base=strict(v['rows'][1]['request_raw']);report=strict(v['rows'][1]['report_raw']);rid=v['rows'][1]['request_id']
# Abstract fixture projections; these are not forged native receipts or actual reservations.
for f,m in itertools.product(range(16),range(64)):
 a=copy.deepcopy(report)
 for i,k in enumerate(flags):a[k]=bool(f&(1<<i))
 a['reasons']=[k for i,k in enumerate(reasons) if m&(1<<i)]
 test(f'flags {f:02d}-{m:02d}',base,a,rid,f==0 and m==63)
for mem,cpu,slots in itertools.product([0,1,51539607552,51539607553],[0,1,32000,32001],[0,1,32,33]):
 a=copy.deepcopy(base);b=copy.deepcopy(report);a.update(memory_bytes=mem,cpu_millis=cpu,slots=slots);b['requested']=[mem,cpu,slots]
 test(f'bounds {mem}-{cpu}-{slots}',a,b,rid,1<=mem<=51539607552 and 1<=cpu<=32000 and 1<=slots<=32)
for label,kind,key,value in [('nonfixture','q','fixture_only',False),('wrong-scope','q','provenance','0'*64),('wrong-request','r','request','0'*64),('wrong-workload','r','workload','other'),('wrong-admission','r','admission','ALLOW'),('reordered-reasons','r','reasons',list(reversed(reasons))),('duplicate-reasons','r','reasons',reasons+[reasons[0]]),('wrong-demand','r','requested',[1,1,1]),('extra-field','r','extra',True)]:
 a=copy.deepcopy(base);b=copy.deepcopy(report);(a if kind=='q' else b)[key]=value
 test('shape '+label,a,b,rid,False)
(p/'project/app/main.blood').write_text('\n'.join(lines)+'\n')
out=dict(status='PASS',prior_manifest_entries=58,actual_planning_reports=3,domain_hashes=9,shared_provenance_fields=len(pairs),test_groups=counts,tests=sum(counts.values()),admission='HOLD',execution_authorized=False,capacity_reserved=False,source_authenticated=False)
(p/'evidence/summary.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
