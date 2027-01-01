import pathlib,json,hashlib,subprocess
p=pathlib.Path.cwd();sha=lambda b:hashlib.sha256(b).hexdigest();load=lambda f:json.loads(f.read_bytes());raw=lambda f:f.read_text()
w=load(p/'world-bundle.json');k=load(p/'kernel-qualification.json');assert len(w['pairs'])==216 and len(k['rows'])==8 and len(k['controls'])==3
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
arms=[]
for row in k['rows']:
 label=row['label'];d=p/'kernel-runs'/label;f=p/'runs'/label;l=row['layout'];j=p/f'native-{l}';fixture=p/'layouts'/l;db=j/'observations.sgj';source=fixture/'spatial.sgj'
 for name,h in row['files'].items():assert sha((d/name).read_bytes())==h
 q=load(f/'request.json');r=load(f/'receipt.json');x=load(f/'report.json')['results'][0];e=x['receipt'];jh=sha(db.read_bytes());sh=sha(source.read_bytes())
 assert row['journal']==jh and row['batch']==e['sha256'] and row['browser_receipt']==sha((f/'receipt.json').read_bytes())
 recovered=json.loads(subprocess.check_output([recover,str(db),str(j/'anchor.json'),str(source),str(fixture/'anchor1.json'),e['sha256'],q['module'],q['catalog'],q['source']],timeout=20,stderr=subprocess.DEVNULL))
 assert recovered==e and len(e['payload']['records'])==33
 assert sha(db.read_bytes())==jh and sha(source.read_bytes())==sh
 a=dict(label=label,journal=jh,batch=e['sha256'],request_raw=raw(f/'request.json'),receipt_raw=raw(f/'receipt.json'),samples_raw=raw(f/'samples.json'),report_raw=raw(f/'report.json'))
 a.update(kernel={n:raw(d/n) for n in ['request.json','before.json','after.json','result.json','properties.txt']},kernel_pins={n:row['files'][n] for n in ['request.json','before.json','after.json','result.json','properties.txt']})
 arms.append(a)
w['schema']='turing.kernel-world-review.v1';w['arms']=arms;w['browser_qualification_sha256']=sha((p/'kernel-qualification.json').read_bytes());w['source_authenticated']=False;w['execution_authorized']=False
(p/'bundle.json').write_text(json.dumps(w,sort_keys=True,separators=(',',':')))
print('8 exact recovered native batches, 264 observations, unchanged source journals, 216 prior world requests')
