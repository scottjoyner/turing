/* Bounded UTF-8 longest-match tokenizer; inactive-bank vocabulary transaction. */
#include <stdint.h>
#define V 256
#define T 32
#define N (1+V*T)
#define LIMIT 4096
#define SCRATCH 16384
static uint8_t scratch[SCRATCH],decoded[LIMIT];
static uint16_t ids[LIMIT];
typedef struct {uint16_t child,next,terminal;uint8_t byte;} Node;
typedef struct {Node trie[N];uint8_t tokens[V][T],length[V];uint16_t used,count;} Bank;
static Bank banks[2];static int active=-1,out_kind,out_n;
static int utf8(const uint8_t*p,int n){
 for(int i=0;i<n;){unsigned c=p[i++];if(c<128)continue;int k;unsigned cp,min;
  if(c>=194&&c<=223){k=1;cp=c&31;min=128;}else if(c>=224&&c<=239){k=2;cp=c&15;min=2048;}else if(c>=240&&c<=244){k=3;cp=c&7;min=65536;}else return 0;
  if(i+k>n)return 0;while(k--){unsigned b=p[i++];if((b&192)!=128)return 0;cp=(cp<<6)|(b&63);}
  if(cp<min||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff))return 0;
 }return 1;
}
static unsigned u16(int p){return scratch[p]+256u*scratch[p+1];}
static uint16_t edge(Bank*b,uint16_t n,uint8_t c){for(uint16_t p=b->trie[n].child;p;p=b->trie[p].next)if(b->trie[p].byte==c)return p;return 0;}
unsigned input_ptr(void){return (unsigned)(uintptr_t)scratch;}
unsigned ids_ptr(void){return (unsigned)(uintptr_t)ids;}
unsigned text_ptr(void){return (unsigned)(uintptr_t)decoded;}
int count(void){return active<0?0:banks[active].count;}
int result_kind(void){return out_kind;} int result_count(void){return out_n;}
int admit(int n){
 out_kind=out_n=0;if(n<17||n>16+V*(T+1))return -1;
 const char magic[]="TURVOC01";for(int i=0;i<8;i++)if(scratch[i]!=(uint8_t)magic[i])return -1;
 unsigned count=u16(10);if(u16(8)!=1||count<1||count>V||u16(12)!=T||u16(14)!=0)return -1;
 int idx=active==0?1:0;Bank*b=&banks[idx];b->used=1;b->count=count;b->trie[0]=(Node){0,0,0,0};int pos=16;
 for(unsigned id=0;id<count;id++){
  if(pos>=n)return -1;int len=scratch[pos++];if(len<1||len>T||pos+len>n||!utf8(scratch+pos,len))return -1;
  b->length[id]=len;uint16_t node=0;
  for(int j=0;j<len;j++){
   uint8_t c=scratch[pos++];b->tokens[id][j]=c;uint16_t next=edge(b,node,c);
   if(!next){if(b->used>=N)return -1;next=b->used++;b->trie[next]=(Node){0,b->trie[node].child,0,c};b->trie[node].child=next;}
   node=next;
  }
  if(b->trie[node].terminal)return -1;b->trie[node].terminal=id+1;
 }
 if(pos!=n)return -1;active=idx;return count;
}
int encode(int n){
 out_kind=out_n=0;if(active<0||n<0||n>LIMIT||!utf8(scratch,n))return -1;Bank*b=&banks[active];int pos=0,k=0;
 while(pos<n){uint16_t node=0,terminal=0;int end=pos;
  for(int j=pos;j<n&&j-pos<T;j++){node=edge(b,node,scratch[j]);if(!node)break;if(b->trie[node].terminal){terminal=b->trie[node].terminal;end=j+1;}}
  if(!terminal)return -2;ids[k++]=terminal-1;pos=end;
 }
 out_kind=1;out_n=k;return k;
}
int decode(int n){
 out_kind=out_n=0;if(active<0||n<0||n>LIMIT)return -1;Bank*b=&banks[active];int k=0;
 for(int i=0;i<n;i++){unsigned id=u16(i*2);if(id>=b->count||k+b->length[id]>LIMIT)return -1;for(int j=0;j<b->length[id];j++)decoded[k++]=b->tokens[id][j];}
 out_kind=2;out_n=k;return k;
}
