/* R18 fixed-shape decoder, FP32 embedding/output and block INT8 layer weights; FP32 activations and KV cache. */
#define D 8
#define H 2
#define HD 4
#define L 2
#define F 16
#define V 16
#define T 32
#define BASE (V*D+T*D)
#define STRIDE (4*D*D+2*D*F)
#define N (BASE+L*STRIDE+V*D)
#define B 32
#define NB 32
#define QN 1024
#define PN 512
static signed char weights[QN],stage[QN];
static float fp[PN],fpstage[PN],scale[NB],ss[NB],keys[L][T][D],vals[L][T][D],logits[V];
static unsigned char seen[QN],pseen[PN],sseen[NB];
static int ready,len,valid,loaded,ploaded,scales;
int count(void){return N;} int blocks(void){return NB;} int position(void){return len;}
void reset(void){len=0;valid=0;}
void begin(void){loaded=0;ploaded=0;scales=0;for(int i=0;i<QN;i++)seen[i]=0;for(int i=0;i<PN;i++)pseen[i]=0;for(int i=0;i<NB;i++)sseen[i]=0;}
int put(int i,int x){if(i<0||i>=QN||x< -127||x>127)return -1;if(!seen[i]){seen[i]=1;loaded++;}stage[i]=x;return 0;}
int put_fp(int i,float x){if(i<0||i>=PN||!__builtin_isfinite(x)||x>2||x< -2)return -1;if(!pseen[i]){pseen[i]=1;ploaded++;}fpstage[i]=x;return 0;}
int put_scale(int i,float x){if(i<0||i>=NB||!__builtin_isfinite(x)||x<=0||x>2.0f/127.0f)return -1;if(!sseen[i]){sseen[i]=1;scales++;}ss[i]=x;return 0;}
int commit(void){if(loaded!=QN||ploaded!=PN||scales!=NB)return -1;for(int i=0;i<QN;i++)weights[i]=stage[i];for(int i=0;i<PN;i++)fp[i]=fpstage[i];for(int i=0;i<NB;i++)scale[i]=ss[i];ready=1;reset();begin();return 0;}
static float w(int i){if(i<384)return fp[i];if(i>=1408)return fp[i-1024];i-=384;return (float)weights[i]*scale[i/B];}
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
