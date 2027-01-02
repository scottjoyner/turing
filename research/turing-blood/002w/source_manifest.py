import hashlib,json,pathlib,sys
w=pathlib.Path(sys.argv[1]);base=pathlib.Path(sys.argv[2]);sha=lambda b:hashlib.sha256(b).hexdigest()
def inventory(root):
 out={}
 for name in ['magnitude','native']:
  for p in sorted((root/name).rglob('*')):
   rel=p.relative_to(root);parts=rel.parts
   if any(x in ('.git','target','__pycache__') for x in parts):continue
   if p.is_symlink():out[str(rel)]={'symlink':str(p.readlink())}
   elif p.is_file():out[str(rel)]={'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())}
 return out
old=inventory(base);new=inventory(w);added=sorted(set(new)-set(old));removed=sorted(set(old)-set(new));changed=sorted(k for k in old.keys()&new.keys() if old[k]!=new[k]);assert added==['magnitude/strata-knowledge/examples/qualify_planning_consumer.rs','magnitude/strata-knowledge/src/turing_planning_consumer.rs'];assert not removed;assert changed==['magnitude/strata-knowledge/src/lib.rs'];m={'schema':'turing.research-source-inventory.v1','base':'private-053','files':new,'added':added,'changed':changed,'removed':removed,'exclusions':['.git','target','__pycache__']};data=(json.dumps(m,sort_keys=True,separators=(',',':'))+'\n').encode();(w/'evidence/source-manifest.json').write_bytes(data);s={'files':len(new),'base_files':len(old),'added':len(added),'changed':len(changed),'removed':len(removed),'manifest_sha256':sha(data)};(w/'evidence/source-summary.json').write_text(json.dumps(s,indent=2)+'\n');print(json.dumps(s))
