/* R26 wider block-adaptive decoder: 32 symbols, width 16, four heads, 64 context. */
#define D 16
#define H 4
#define HD 4
#define L 2
#define F 32
#define V 32
#define T 64
#define BASE (V*D+T*D)
#define STRIDE (4*D*D+2*D*F)
#define N (BASE+L*STRIDE+V*D)
#define B 32
#define NB (N/B)
static unsigned char packed[N*2],stage[N*2];
static int offsets[NB],widths[NB],so[NB],sw[NB];
static float scale[NB],ss[NB],keys[L][T][D],vals[L][T][D],logits[V];
static int ready,len,valid,blocks_loaded,items,used,active_bytes;
int count(void){return N;} int blocks(void){return NB;} int position(void){return len;} int packed_bytes(void){return active_bytes;}
void reset(void){len=0;valid=0;}
void begin(void){blocks_loaded=0;items=B;used=0;}
int block(int width,float s){
 if(blocks_loaded>=NB||items!=B||(width!=1&&width!=2)||!__builtin_isfinite(s)||s<=0||s>2.0f/(width==1?127:32767))return -1;
 so[blocks_loaded]=used;sw[blocks_loaded]=width;ss[blocks_loaded]=s;blocks_loaded++;items=0;return 0;
}
int put(int x){
 if(blocks_loaded<1||items>=B)return -1;
 int width=sw[blocks_loaded-1],max=width==1?127:32767;
 if(x< -max||x>max||used+width>N*2)return -1;
 unsigned u=(unsigned)x;stage[used++]=(unsigned char)u;if(width==2)stage[used++]=(unsigned char)(u>>8);items++;return 0;
}
int commit(void){
 if(blocks_loaded!=NB||items!=B)return -1;
 for(int i=0;i<used;i++)packed[i]=stage[i];
 for(int i=0;i<NB;i++){offsets[i]=so[i];widths[i]=sw[i];scale[i]=ss[i];}
 active_bytes=used;ready=1;reset();begin();return 0;
}
static float w(int i){
 int b=i/B,width=widths[b],p=offsets[b]+(i%B)*width,x=packed[p];
 if(width==2){x+=256*packed[p+1];if(x>=32768)x-=65536;}else if(x>=128)x-=256;
 return (float)x*scale[b];
}
static void norm(const float*x,float*y){float s=0;for(int i=0;i<D;i++)s+=x[i]*x[i];s=1/__builtin_sqrtf(s/D+1e-5f);for(int i=0;i<D;i++)y[i]=x[i]*s;}
static void mat(const float*x,float*y,int off,int rows,int cols){for(int i=0;i<rows;i++){float s=0;for(int j=0;j<cols;j++)s+=w(off+i*cols+j)*x[j];y[i]=s;}}
static float ex(float x){if(x< -80)return 0;float y=x/128;float p=1+y*(1+y*(.5f+y*(.1666666667f+y*(.0416666667f+y*.0083333333f))));for(int i=0;i<7;i++)p*=p;return p;}
int step(int token){
 if(!ready||token<0||token>=V||len>=T)return -1;
 float x[D],n[D],q[D],a[D],o[D],h[F],f[D],s[T];
 for(int j=0;j<D;j++)x[j]=w(token*D+j)+w(V*D+len*D+j);
 for(int l=0;l<L;l++){
  int b=BASE+l*STRIDE;norm(x,n);mat(n,q,b,D,D);mat(n,keys[l][len],b+D*D,D,D);mat(n,vals[l][len],b+2*D*D,D,D);
  for(int head=0;head<H;head++){
   int off=head*HD;float mx=-1e30f,z=0;
   for(int t=0;t<=len;t++){float dot=0;for(int j=0;j<HD;j++)dot+=q[off+j]*keys[l][t][off+j];s[t]=dot*.5f;if(s[t]>mx)mx=s[t];}
   for(int j=0;j<HD;j++)a[off+j]=0;
   for(int t=0;t<=len;t++){float p=ex(s[t]-mx);z+=p;for(int j=0;j<HD;j++)a[off+j]+=p*vals[l][t][off+j];}
   for(int j=0;j<HD;j++)a[off+j]/=z;
  }
  mat(a,o,b+3*D*D,D,D);for(int j=0;j<D;j++)x[j]+=o[j];
  norm(x,n);mat(n,h,b+4*D*D,F,D);for(int j=0;j<F;j++)if(h[j]<0)h[j]=0;mat(h,f,b+4*D*D+F*D,D,F);for(int j=0;j<D;j++)x[j]+=f[j];
 }
 norm(x,n);mat(n,logits,BASE+L*STRIDE,V,D);
 int best=0;for(int j=1;j<V;j++)if(logits[j]>logits[best])best=j;
 len++;valid=1;return best;
}
float logit(int i){return valid&&i>=0&&i<V?logits[i]:__builtin_nanf("");}
