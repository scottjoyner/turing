import json,hashlib,pathlib,subprocess
p=pathlib.Path.cwd();d=p/'inputs';sha=lambda b:hashlib.sha256(b).hexdigest();load=lambda f:json.loads(f.read_bytes());canonical=lambda x:json.dumps(x,sort_keys=True,separators=(',',':')).encode()
raw=lambda f:f.read_text()
world=load(d/'policy-input.json');requests=load(d/'requests.json');results=load(d/'world-result.json')
assert results['input_sha256']==sha((d/'policy-input.json').read_bytes()) and results['requests_sha256']==sha((d/'requests.json').read_bytes())
pairs=[]
for q,r in zip(requests,results['decisions'],strict=True):
 if q['world']=='034-TWO-DEPTH' and q['policy']==8:
  assert r['receipt']['request_sha256']==sha(canonical(q)) and r['receipt_sha256']==sha(canonical(r['receipt']))
  pairs.append(dict(request=q,receipt=r))
assert len(pairs)==216
qual=load(d/'qualification.json');assert qual['status']=='PASS' and qual['native_records']==264
recover='/home/scott/turing-blood-030b.HbuAXH/native-target/debug/sg_turing_recover'
arms=[];holds=[]
for f in sorted((d/'runs').iterdir()):
 q=load(f/'request.json');r=load(f/'receipt.json');s=load(f/'samples.json')
 assert sha((f/'request.json').read_bytes())==r['request_sha256'] and sha((f/'samples.json').read_bytes())==r['samples_sha256']
 assert r['peak_sampled_group_rss_bytes']==max(x['rss_bytes'] for x in s) and r['elapsed_ms']==s[-1]['elapsed_ms'] and r['cleanup'] and not r['execution_authorized']
 if r['outcome']=='HOLD':
  assert not (f/'report.json').exists();holds.append(dict(label=f.name,reason=r['reason']));continue
 report=load(f/'report.json');assert sha((f/'report.json').read_bytes())==r['report_sha256']
 x=report['results'][0];e=x['receipt'];layout=q['layout'];fixture=d/'layouts'/layout;cfg=load(fixture/'fixture-config.json');j=d/f'native-{layout}';db=j/'observations.sgj';before=sha(db.read_bytes());source=fixture/'spatial.sgj';s_before=sha(source.read_bytes())
 assert q['catalog']==cfg['binding']['catalog'] and q['source']==cfg['binding']['source'] and q['module']==cfg['binding']['kernel'] and q['oracle']==cfg['oracleHash']
 rec=json.loads(subprocess.check_output([recover,str(db),str(j/'anchor.json'),str(source),str(fixture/'anchor1.json'),e['sha256'],q['module'],q['catalog'],q['source']],timeout=20,stderr=subprocess.DEVNULL));assert rec==e and len(e['payload']['records'])==33
 assert sha(db.read_bytes())==before and sha(source.read_bytes())==s_before
 row=next(a for a in qual['rows'] if a['label']==f.name);assert row['batch']==e['sha256'] and row['journal']==before and row['supervisor_receipt']==sha((f/'receipt.json').read_bytes())
 assert row['rss']==r['peak_sampled_group_rss_bytes'] and row['elapsed_ms']==r['elapsed_ms'] and row['transport']==x['transport'] and row['partial']==x['peakPartial']
 arms.append(dict(label=f.name,request_raw=raw(f/'request.json'),receipt_raw=raw(f/'receipt.json'),samples_raw=raw(f/'samples.json'),report_raw=raw(f/'report.json'),journal=before,batch=e['sha256']))
assert len(arms)==8 and len(holds)==2
bundle=dict(schema='turing.browser-world-review.v1',world_input_sha256=results['input_sha256'],world_requests_sha256=results['requests_sha256'],world_result_sha256=sha((d/'world-result.json').read_bytes()),browser_qualification_sha256=sha((d/'qualification.json').read_bytes()),pairs=pairs,arms=arms,source_authenticated=False,execution_authorized=False)
(p/'bundle.json').write_bytes(canonical(bundle));print('216 exact pinned world receipts; 8 freshly recovered native browser batches; 264 records; 2 stop controls excluded')
