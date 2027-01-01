import hashlib,json,pathlib,subprocess,sys,itertools,copy,shutil
w=pathlib.Path(sys.argv[1]); b=w/'turing_browser_review'; index=w/'evidence/index.json'; sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest(); load=lambda p:json.loads(p.read_bytes()); raw=load(index); pins={r['layout']:r['catalog'] for r in raw['rows']}; base=w/'evidence'; prior=load(base/'prior-qualification.json')['rows']; results=[]; negatives=[]; checks=0
for layout,pressure,rss,deadline,dom in itertools.product(['xy','xz'],[0,32],[1100000000,1300000000,1500000000],[1500,3000],[0,1]):
 args=[str(b),str(w),str(index),sha(index),'034-TWO-DEPTH',pins[layout],str(pressure),str(rss),str(deadline),str(dom)]; p=subprocess.run(args,capture_output=True,check=True,timeout=10); v=json.loads(p.stdout); assert v['admission']=='HOLD' and v['execution_authorized'] is False and v['source_authenticated'] is False and v['verified_reviews']==8 and v['verified_stops']==2
 rows=[r for r in prior if r['layout']==layout and r['pressure']==pressure]; eligible=[]; assert len(rows)==len(v['candidates'])==2
 for r in rows:
  c=next(x for x in v['candidates'] if x['label']==r['label']); ok=r['rss']<=rss and r['elapsed_ms']<=deadline and (not dom or r['dom_frames']==33); assert (c['transport'],c['partial'],c['rss'],c['elapsed_ms'],c['dom_frames'],c['eligible'])==(r['transport'],r['partial'],r['rss'],r['elapsed_ms'],r['dom_frames'],ok); checks+=1
  if ok: eligible.append((r['transport'],r['partial'],r['rss'],r['elapsed_ms'],r['label']))
 assert v['selected_for_review']==(min(eligible)[-1] if eligible else None);results.append(v)
def refuse(label,args):
 p=subprocess.run([str(b),*map(str,args)],capture_output=True,timeout=10); assert p.returncode!=0 and not p.stdout,label; negatives.append({'name':label,'stderr':p.stderr.decode().strip()})
args=[w,index,sha(index),'034-TWO-DEPTH',pins['xz'],0,1500000000,3000,0];
for label,pos,value in [('wrong index pin',2,'0'*64),('unknown world',3,'other-world'),('unknown catalog',4,'0'*64),('unsupported pressure',5,1),('zero RSS',6,0),('zero deadline',7,0),('invalid DOM policy',8,2)]:
 z=args.copy();z[pos]=value;refuse(label,z)
for label,change in [('duplicate label',lambda a:a['rows'].__setitem__(1,copy.deepcopy(a['rows'][0]))),('missing arm',lambda a:a['rows'].pop()),('scope mismatch',lambda a:a['rows'][0].update(catalog='f'*64)),('invalid receipt pin',lambda a:a['rows'][0].update(receipt='0'*64)),('invalid recovered pin',lambda a:next(r for r in a['rows'] if r['recovered']).update(recovered='0'*64)),('path label',lambda a:a['rows'][0].update(label='../other'))]:
 a=copy.deepcopy(raw);change(a);p=base/f'negative-{len(negatives)}.json';p.write_text(json.dumps(a));z=args.copy();z[1]=p;z[2]=sha(p);refuse(label,z)
summary=dict(status='PASS',decisions=len(results),candidate_checks=checks,selected=sum(x['selected_for_review'] is not None for x in results),held=sum(x['selected_for_review'] is None for x in results),negative_controls=negatives,source_authenticated=False,execution_authorized=False,admission='HOLD');(base/'review-results.json').write_text(json.dumps(results,indent=2)+'\n');(base/'qualification.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
