#!/usr/bin/env python3
"""Train a 32-symbol, width-16, 4-head, 2-layer period-three decoder."""
import argparse, hashlib, itertools, json, pathlib, struct
import torch
from torch import nn
from torch.nn import functional as F
D,H,L,V,T,FF=16,4,2,32,64,32
BASE=V*D+T*D; STRIDE=4*D*D+2*D*FF; N=BASE+L*STRIDE+V*D
class Model(nn.Module):
    def __init__(self):
        super().__init__(); self.w=nn.Parameter(torch.randn(N)*.15)
    def forward(self,t):
        w=self.w; n=t.shape[1]; x=w[:V*D].view(V,D)[t]+w[V*D:BASE].view(T,D)[:n]
        def norm(x): return x*torch.rsqrt(x.square().mean(-1,keepdim=True)+1e-5)
        def mat(x,off,r,c): return F.linear(x,w[off:off+r*c].view(r,c))
        for l in range(L):
            b=BASE+l*STRIDE; y=norm(x)
            q,k,v=[mat(y,b+D*D*j,D,D).reshape(-1,n,H,D//H).transpose(1,2) for j in range(3)]
            a=F.scaled_dot_product_attention(q,k,v,is_causal=True).transpose(1,2).reshape(-1,n,D)
            x=x+mat(a,b+3*D*D,D,D); x=x+mat(F.relu(mat(norm(x),b+4*D*D,FF,D)),b+4*D*D+FF*D,D,FF)
        return mat(norm(x),BASE+L*STRIDE,V,D)
def split():
    # All six permutations of each distinct-symbol triple stay in one split.
    groups=[[],[],[]]
    for a,b,c in itertools.combinations(range(V),3):
        k=(a*31+b*17+c*13)%10
        groups[1 if k==0 else 2 if k==1 else 0].extend(itertools.permutations((a,b,c)))
    return [torch.tensor(g,dtype=torch.long) for g in groups]
def batch(triples,n=T+1): return triples[:,torch.arange(n)%3]
@torch.no_grad()
def score(m,triples):
    correct=total=0; loss=0.
    for p in triples.split(128):
        data=batch(p); logits=m(data[:,:-1])[:,2:]; y=data[:,3:]; correct+=int((logits.argmax(-1)==y).sum()); total+=y.numel(); loss+=float(F.cross_entropy(logits.reshape(-1,V),y.flatten(),reduction='sum'))
    return dict(triples=len(triples),positions=total,correct=correct,loss=loss/total)
def main():
    p=argparse.ArgumentParser(); p.add_argument('--steps',type=int,default=1000); p.add_argument('--seed',type=int,default=26); p.add_argument('--output',type=pathlib.Path,default=pathlib.Path(__file__).parent); a=p.parse_args()
    if not 1<=a.steps<=20000: raise ValueError('steps')
    torch.set_num_threads(1); torch.manual_seed(a.seed); torch.use_deterministic_algorithms(True)
    train,val,test=split(); m=Model(); opt=torch.optim.AdamW(m.parameters(),lr=.006,weight_decay=.001)
    before=score(m,val[:384]); print(json.dumps({'before_validation_sample':before}),flush=True)
    for step in range(a.steps):
        data=batch(train[torch.randint(len(train),(48,))]); logits=m(data[:,:-1])[:,2:]; loss=F.cross_entropy(logits.reshape(-1,V),data[:,3:].flatten()); opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(),1); opt.step()
        with torch.no_grad(): m.w.clamp_(-2,2)
        if (step+1)%250==0: print(json.dumps({'step':step+1,'loss':float(loss.detach()),'validation_sample':score(m,val[:384])}),flush=True)
    raw=struct.pack('<%df'%N,*m.w.detach().tolist()); result=dict(seed=a.seed,steps=a.steps,torch=torch.__version__,parameters=N,before_validation_sample=before,train=score(m,train),validation=score(m,val),test=score(m,test),weights_sha256=hashlib.sha256(raw).hexdigest()); a.output.mkdir(parents=True,exist_ok=True); (a.output/'weights.f32').write_bytes(raw); (a.output/'training.json').write_text(json.dumps(result,indent=2)+'\n'); print(json.dumps(result),flush=True)
if __name__=='__main__': main()
