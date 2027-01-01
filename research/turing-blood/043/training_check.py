import json,pathlib,hashlib,sys
P=pathlib.Path;w=P(sys.argv[1]);k=P(sys.argv[2]);l=P(sys.argv[3])
expected=[(k,'inventory.json','daf34250e8e0db31e5d918487f1af6c82526e5e61e9422df0bce53c31d44c24b'),(l,'holdout-inventory.json','8b5adce4fa2a4ce6a9959380290ada8f85ea2136b97f4881beb62945d4e5482f')]
a={}
for root,name,pin in expected:
 raw=(root/name).read_bytes();assert hashlib.sha256(raw).hexdigest()==pin
 for e in json.loads(raw):
  b=(root/'arms'/e['file']).read_bytes();assert len(b)==e['bytes'] and hashlib.sha256(b).hexdigest()==e['sha256']
  key=(e['scene'],e['session'],e['cap'],e['mode']);assert key not in a;a[key]=json.loads(b)
assert len(a)==80
count=frames=worst=0
for scene in range(5):
 for p in json.load(open(w/f'prediction-{scene}.json'))['results']:
  for s in (1,2):
   r=a[scene,s,p['cap'],p['mode']]
   for key in ['catalog','source','frames','aggregate','floor','bytes','decodes','peakPartial','visible','correct']:assert p[key]==r[key]
   assert len(p['samples'])==len(r['samples'])
   for x,y in zip(p['samples'],r['samples']):
    for key in x:assert x[key]==y[key]
    frames+=1
   assert p['partialUpper']>=r['peakPartial'];worst=max(worst,r['rssBytes']);count+=1
assert (count,frames,worst)==(80,1568,73125888)
print(json.dumps(dict(exact_arm_predictions=count,exact_frame_predictions=frames,rss_training_max=worst),sort_keys=True))
