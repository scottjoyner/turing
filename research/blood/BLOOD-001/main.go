package main
import("encoding/json";"os";"time")
type Case struct{Nodes [][3]int64 `json:"nodes"`; Changed int `json:"changed"`}
type Result struct{Values []uint32 `json:"values"`; Dirty int `json:"dirty"`; FullNS int64 `json:"full_ns"`; IncNS int64 `json:"inc_ns"`}
func value(n [3]int64,v []uint32) uint32 { x:=uint32(n[2]); if n[0]>=0{x+=3*v[n[0]]};if n[1]>=0{x+=5*v[n[1]]};return x }
func full(n [][3]int64) []uint32 {v:=make([]uint32,len(n)); for i,r:=range n{v[i]=value(r,v)};return v}
func main(){ b,e:=os.ReadFile(os.Args[1]);if e!=nil{panic(e)};var cases []Case;if e=json.Unmarshal(b,&cases);e!=nil{panic(e)};out:=[]Result{}; for _,c:=range cases{v:=full(c.Nodes);c.Nodes[c.Changed][2]^=1;t:=time.Now();f:=full(c.Nodes);ft:=time.Since(t).Nanoseconds();t=time.Now();dirty:=make([]bool,len(v));dirty[c.Changed]=true;count:=0;for i,r:=range c.Nodes{if dirty[i]||(r[0]>=0&&dirty[r[0]])||(r[1]>=0&&dirty[r[1]]){dirty[i]=true;count++;v[i]=value(r,v)}};it:=time.Since(t).Nanoseconds();for i:=range f{if f[i]!=v[i]{panic("incremental mismatch")}};out=append(out,Result{v,count,ft,it})};if e=json.NewEncoder(os.Stdout).Encode(out);e!=nil{panic(e)}}
