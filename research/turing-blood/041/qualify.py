import pathlib,json,hashlib,collections,itertools,subprocess,copy
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();canonical=lambda x:json.dumps(x,sort_keys=True,separators=(',',':')).encode();raw=(p/'bundle.json').read_bytes();b=json.loads(raw);r=json.load(open('result.json'))
assert r['input_sha256']==sha(raw) and not r['execution_authorized'] and not r['source_authenticated'] and r['admission']=='HOLD'
groups=collections.defaultdict(list);units=set();seen_arms=set()
for a in b['arms']:
 q=json.loads(a['request_raw']);rec=json.loads(a['receipt_raw']);s=json.loads(a['samples_raw']);x=json.loads(a['report_raw'])['results'][0];k=a['kernel']
 kr,be,af,z=[json.loads(k[n+'.json']) for n in ['request','before','after','result']]
 assert all(sha(v.encode())==a['kernel_pins'][n] for n,v in k.items())
 assert all(rec[n+'_sha256']==sha(a[n+'_raw'].encode()) for n in ['request','samples','report'])
 assert kr['unit'] not in units;units.add(kr['unit'])
 ident=(q['layout'],q['mode'],q['pressure_mib']);assert ident not in seen_arms;seen_arms.add(ident)
 assert be['cgroup']==af['cgroup'] and af['cgroup'].endswith('/'+kr['unit'])
 assert int(af['memory.peak'])<=kr['memory_max']==1536*1048576 and int(af['pids.peak'])<=kr['tasks_max']==384 and kr['swap_max']==int(af['memory.swap.peak'])==0
 assert z['scope_removed'] and z['service_result']=='success' and z['returncode']==0
 assert all(v['cgroup']=='0::'+af['cgroup'] for v in s)
 assert x['domFrames']==(33 if q['mode']=='baseline' else 0)
 groups[q['layout'],q['mode']].append((int(af['memory.peak']),z['elapsed_ms'],int(af['pids.peak']),x['transport'],x['peakPartial']))
assert len(seen_arms)==8 and all(len(v)==2 for v in groups.values())
env={k:[max(x[i] for x in g) for i in range(5)] for k,g in groups.items()}
pairs={sha(canonical(x['request'])):x for x in b['pairs']};assert len(pairs)==216
counts=collections.Counter();scopes=collections.defaultdict(collections.Counter);seen=set();node_feasible=combined_hold=alternates=0
for d in r['decisions']:
 pair=pairs[d['world_request_sha256']];q=pair['request'];w=pair['receipt']['receipt'];assert d['world_receipt_sha256']==pair['receipt']['receipt_sha256']==sha(canonical(w))
 mem=d['kernel_memory_review_limit'];ms=d['service_elapsed_review_limit_ms'];tasks=d['task_review_limit'];scope=d['scope'];key=(d['world_request_sha256'],mem,ms,tasks,scope);assert key not in seen;seen.add(key)
 ranks=[];checks={}
 for c in w['checks']:
  k=c['layout'],c['mode'];a=c['worst'];failed=[i for i,(x,y) in enumerate(zip(a,q['limits'])) if x>y];assert c['failed']==failed
  e=env[k];assert (a[0],a[2])==tuple(e[3:]);f=[e[0]>mem,e[1]>ms,e[2]>tasks,scope=='dom-required' and k[1]!='baseline']
  checks[k]=(failed,f)
  if not failed and not any(f):ranks.append((*a[:5],*k))
 expected='hold' if not ranks else ':'.join(min(ranks)[-2:])
 assert expected==d['review'] and d['node_review']==w['review'] and not d['execution_authorized'] and d['admission']=='HOLD'
 assert len(d['checks'])==4
 for c in d['checks']:assert checks[c['layout'],c['mode']]==(c['node_failed'],c['kernel_failed'])
 counts[expected]+=1;scopes[scope][expected]+=1
 if w['review']!='hold':
  node_feasible+=1
  if expected=='hold':combined_hold+=1
  elif expected!=w['review']:alternates+=1
assert seen==set(itertools.product(pairs,[512*1048576,640*1048576,768*1048576],[2000,3000,4000],[256,320,384],['runtime','dom-required']))
assert dict(counts)==r['counts'] and r['native_comparisons']==36 and r['cache_hits']==9
assert dict(counts)=={'hold':11088,'xz:baseline':288,'xz:decoded':288} and (node_feasible,combined_hold,alternates)==(1944,1368,288)
bin=str(p/'target/debug/examples/turing_kernel_world_review');out=subprocess.check_output([bin,'bundle.json',sha(raw)],timeout=90);assert json.loads(out)==r
controls=[]
def refuse(label,v,pin=None):
 f=p/f'negative-{len(controls)}.json';f.write_bytes(canonical(v));z=subprocess.run([bin,str(f),pin or sha(f.read_bytes())],capture_output=True,timeout=20);assert z.returncode!=0 and not z.stdout,(label,z.stdout[:100]);controls.append(label)
def kernel_edit(v,n,k,value):
 a=v['arms'][0];name=n+'.json';x=json.loads(a['kernel'][name]);x[k]=value;a['kernel'][name]=canonical(x).decode();a['kernel_pins'][name]=sha(a['kernel'][name].encode())
refuse('wrong bundle pin',b,'0'*64)
for label,edit in [('missing arm',lambda z:z['arms'].pop()),('duplicate arm',lambda z:z['arms'].__setitem__(1,copy.deepcopy(z['arms'][0]))),('authority escalation',lambda z:z.update(execution_authorized=True)),('raw report mismatch',lambda z:z['arms'][0].update(report_raw='{}')),('wrong world',lambda z:z['pairs'][0]['request'].update(world='033A')),('wrong catalog',lambda z:z['pairs'][0]['request']['catalogs'].update(xz='0'*64)),('changed kernel raw pin',lambda z:z['arms'][0]['kernel_pins'].update({'after.json':'0'*64})),('repinned wrong kernel group',lambda z:kernel_edit(z,'after','cgroup','wrong')),('repinned swap enabled',lambda z:kernel_edit(z,'after','memory.swap.max','1')),('repinned scope not removed',lambda z:kernel_edit(z,'result','scope_removed',False)),('repinned task overrun',lambda z:kernel_edit(z,'after','pids.peak','385')),('repinned OOM event',lambda z:kernel_edit(z,'after','memory.events.local','max 1\noom 1\noom_kill 1\noom_group_kill 1')),('repinned kernel limit',lambda z:kernel_edit(z,'request','memory_max',1))]:
 v=copy.deepcopy(b);edit(v);refuse(label,v)
out=dict(status='PASS',decisions=len(seen),candidate_checks=len(seen)*4,counts=dict(counts),by_scope=scopes,node_feasible=node_feasible,combined_hold=combined_hold,alternative_reviews=alternates,controls=controls,replays=1,execution_authorized=False,admission='HOLD')
(p/'qualification.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
