import ctypes as C,json,pathlib
p=pathlib.Path(__file__).resolve().parent
lib=C.CDLL(str(p/'kernel.so')); U=C.c_uint64; P=C.POINTER(U)
lib.turing_rank.argtypes=[P,C.c_size_t,P,C.c_size_t,U];lib.turing_rank.restype=U
lib.blood_last_trap_code.restype=C.c_int32
cases=json.loads((p.parent/'001d/evidence/cases.json').read_text());rows=[];count=0
for c in cases:
 es=sorted(c['m']['partitions'],key=lambda e:e['id']);x,z=c['c']['x'],c['c']['z'];ds=[]
 for e in es:
  b=e['pin']['bounds'];dx=max(b['min'][0]-x,0,x-b['max'][0]);dz=max(b['min'][2]-z,0,z-b['max'][2]);ds.append(int((dx*dx+dz*dz)*16))
 n=len(ds);ids=list(range(n));ranks=[sum((v,j)<(d,i) for j,v in enumerate(ds)) for i,d in enumerate(ds)];A=(U*n)(*ds);B=(U*n)(*ids)
 for i,r in enumerate(ranks):
  assert lib.turing_rank(A,n,B,n,i)==r and lib.blood_last_trap_code()==0;count+=1
 rows.append(dict(ds=ds,ids=ids,ranks=ranks))
assert lib.turing_rank(A,n,B,n,n)==33
assert lib.turing_rank(A,n,B,n-1,0)==33
(p/'vectors.json').write_text(json.dumps(rows,separators=(',',':'))+'\n');print(json.dumps(dict(native=count,invalid=2)))
