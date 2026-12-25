#include <wasm_simd128.h>
#define N 64
static float a[N],b[N];
static signed char qa[N],qb[N];
int put(int i,float x,float y,int q,int r){if(i<0||i>=N||!__builtin_isfinite(x)||!__builtin_isfinite(y)||q< -128||q>127||r< -128||r>127)return -1;a[i]=x;b[i]=y;qa[i]=q;qb[i]=r;return 0;}
float dot(int n){if(n<0||n>N)return 0;v128_t s=wasm_f32x4_splat(0);int i=0;for(;i+4<=n;i+=4)s=wasm_f32x4_add(s,wasm_f32x4_mul(wasm_v128_load(a+i),wasm_v128_load(b+i)));float t=wasm_f32x4_extract_lane(s,0)+wasm_f32x4_extract_lane(s,1)+wasm_f32x4_extract_lane(s,2)+wasm_f32x4_extract_lane(s,3);for(;i<n;i++)t+=a[i]*b[i];return t;}
float blockdot(int n,float s0,float s1){if(n<0||n>N||!__builtin_isfinite(s0)||!__builtin_isfinite(s1)||s0<=0||s1<=0)return 0;int p=0,q=0;for(int i=0;i<n;i++)if(i<32)p+=qa[i]*qb[i];else q+=qa[i]*qb[i];return p*s0+q*s1;}
/* Tiny causal attention model: vocabulary 8, width 4, context 16. Learned weights supplied by host. */
static float w[32], head[32], keys[16][4], vals[16][4];static int len;
int weight(int bank,int i,float v){if(bank<0||bank>1||i<0||i>=32||!__builtin_isfinite(v)||v>8||v< -8)return -1;(bank?head:w)[i]=v;return 0;}
void reset(void){len=0;}
static float expapprox(float x){if(x< -16)return 0;float y=1+x/256;for(int i=0;i<8;i++)y*=y;return y;}
int step(int token){if(token<0||token>=8||len>=16)return -1;float *q=w+token*4;for(int j=0;j<4;j++)keys[len][j]=vals[len][j]=q[j];len++;float scores[16],mx=-1e30f;for(int i=0;i<len;i++){float s=0;for(int j=0;j<4;j++)s+=q[j]*keys[i][j]*0.5f;scores[i]=s;if(s>mx)mx=s;}float z=0,h[4]={0};for(int i=0;i<len;i++){float p=expapprox(scores[i]-mx);z+=p;for(int j=0;j<4;j++)h[j]+=p*vals[i][j];}int best=0;float top=-1e30f;for(int i=0;i<8;i++){float s=0;for(int j=0;j<4;j++)s+=(h[j]/z+q[j])*head[i*4+j];if(s>top){top=s;best=i;}}return best;}
/* Orthographic rasterizer, bounded 128x128 framebuffer, depth-tested triangles. */
static unsigned pixels[128*128];static float depth[128*128];
unsigned framebuffer(void){return (unsigned)(unsigned long)pixels;}
void clear(void){for(int i=0;i<128*128;i++){pixels[i]=0xff181818;depth[i]=1e30f;}}
static float edge(float ax,float ay,float bx,float by,float x,float y){return (bx-ax)*(y-ay)-(by-ay)*(x-ax);}
int triangle(float ax,float ay,float az,float bx,float by,float bz,float cx,float cy,float cz,unsigned color){float v[]={ax,ay,az,bx,by,bz,cx,cy,cz};for(int i=0;i<9;i++)if(!__builtin_isfinite(v[i])||v[i]>10000||v[i]< -10000)return -1;float area=edge(ax,ay,bx,by,cx,cy);if(area==0)return 0;int count=0;for(int y=0;y<128;y++)for(int x=0;x<128;x++){float u=edge(bx,by,cx,cy,x+.5f,y+.5f)/area,t=edge(cx,cy,ax,ay,x+.5f,y+.5f)/area,r=edge(ax,ay,bx,by,x+.5f,y+.5f)/area;if(u>=0&&t>=0&&r>=0){float z=u*az+t*bz+r*cz;int i=y*128+x;if(z<depth[i]){depth[i]=z;pixels[i]=color;count++;}}}return count;}
