#!/usr/bin/env python3
"""Train Turing's exact 2-layer, 2-head, width-8 decoder on synthetic ABAB sequences."""
import argparse, json, struct, hashlib, pathlib
import torch
from torch import nn
from torch.nn import functional as F
class Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.w=nn.Parameter(torch.randn(1536)*.2)
    def forward(self,t):
        w=self.w; n=t.shape[1]; x=w[:128].view(16,8)[t]+w[128:384].view(32,8)[:n]
        def norm(x): return x*torch.rsqrt(x.square().mean(-1,keepdim=True)+1e-5)
        def mat(x,off,r,c): return F.linear(x,w[off:off+r*c].view(r,c))
        for l in range(2):
            b=384+512*l; y=norm(x)
            q,k,v=[mat(y,b+64*j,8,8).reshape(-1,n,2,4).transpose(1,2) for j in range(3)]
            a=F.scaled_dot_product_attention(q,k,v,is_causal=True).transpose(1,2).reshape(-1,n,8)
            x=x+mat(a,b+192,8,8); x=x+mat(F.relu(mat(norm(x),b+256,16,8)),b+384,8,16)
        return mat(norm(x),1408,16,8)
def split():
    # Split unordered pair families so reverse ordering cannot leak into training.
    pairs=[(a,b) for a in range(16) for b in range(16) if a!=b]
    distance=lambda p:min((p[1]-p[0])%16,(p[0]-p[1])%16)
    train=[p for p in pairs if distance(p) not in (3,5)]
    validation=[p for p in pairs if distance(p)==3]
    test=[p for p in pairs if distance(p)==5]
    assert not set(train)&set(validation) and not set(train)&set(test) and not set(validation)&set(test)
    return [torch.tensor(p,dtype=torch.long) for p in (train,validation,test)]
def batch(pairs,n=33): return pairs[:,torch.arange(n)%2]
@torch.no_grad()
def score(m,pairs):
    data=batch(pairs); logits=m(data[:,:-1])[:,1:]; y=data[:,2:]
    return {'pairs':len(pairs),'positions':y.numel(),'correct':int((logits.argmax(-1)==y).sum()),'loss':float(F.cross_entropy(logits.reshape(-1,16),y.flatten()))}
def main():
    p=argparse.ArgumentParser();p.add_argument('--steps',type=int,default=1200);p.add_argument('--seed',type=int,default=23);p.add_argument('--output',type=pathlib.Path,default=pathlib.Path(__file__).parent);args=p.parse_args()
    if not 1<=args.steps<=20000: raise ValueError('step budget')
    torch.set_num_threads(1);torch.manual_seed(args.seed);torch.use_deterministic_algorithms(True)
    train,val,test=split();m=Model();opt=torch.optim.AdamW(m.parameters(),lr=.008,weight_decay=.001)
    before={'train':score(m,train),'validation':score(m,val)}
    for step in range(args.steps):
        data=batch(train[torch.randint(len(train),(64,))]);logits=m(data[:,:-1])[:,1:];loss=F.cross_entropy(logits.reshape(-1,16),data[:,2:].flatten());opt.zero_grad();loss.backward();torch.nn.utils.clip_grad_norm_(m.parameters(),1);opt.step()
        with torch.no_grad():m.w.clamp_(-2,2)
        if (step+1)%300==0: print(json.dumps({'step':step+1,'loss':float(loss.detach()),'validation':score(m,val)}),flush=True)
    result={'schema':'turing/learned-repeat/v1','seed':args.seed,'steps':args.steps,'torch':torch.__version__,'before':before,'after':{'train':score(m,train),'validation':score(m,val),'test':score(m,test)}}
    raw=struct.pack('<1536f',*m.w.detach().tolist());result['weights_sha256']=hashlib.sha256(raw).hexdigest();result['max_abs_weight']=float(m.w.detach().abs().max());args.output.mkdir(parents=True,exist_ok=True);(args.output/'weights.f32').write_bytes(raw);(args.output/'training.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result),flush=True)
if __name__=='__main__':main()
