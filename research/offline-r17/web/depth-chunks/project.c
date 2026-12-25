/* R38: bounded WASM projection to signed global voxel coordinates. */
#include <stdint.h>
static float depth[4096],pose[12];
static uint8_t seen[4096];
static unsigned mask;
static int n;
static int32_t xyz[4096][3];
static int finite(float x){return __builtin_isfinite(x);}
void reset(void){n=0;mask=0;for(int i=0;i<4096;i++)seen[i]=0;}
int put_depth(int i,float d){if(i<0||i>=4096||!finite(d)||d<0||d>128)return -1;depth[i]=d;seen[i]=1;return 0;}
int put_pose(int i,float v){if(i<0||i>=12||!finite(v)||v< -128||v>128)return -1;pose[i]=v;mask|=1u<<i;return 0;}
int project(int w,int h,float fx,float fy,float cx,float cy,float cell){
 n=0;if(w<1||w>64||h<1||h>64||mask!=4095||!finite(fx)||!finite(fy)||!finite(cx)||!finite(cy)||!finite(cell)||fx<1||fx>4096||fy<1||fy>4096||cx< -64||cx>128||cy< -64||cy>128||cell<.125f||cell>4)return -1;
 for(int i=0;i<w*h;i++)if(!seen[i])return -1;
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
  float d=depth[y*w+x];if(d<=0)continue;
  float p[3]={(x-cx)*d/fx,(y-cy)*d/fy,d};int q[3],ok=1;
  for(int k=0;k<3;k++){float v=(pose[k*4]*p[0]+pose[k*4+1]*p[1]+pose[k*4+2]*p[2]+pose[k*4+3])/cell;if(!finite(v)||v< -128||v>=128){ok=0;break;}int t=(int)v;q[k]=t-(v<(float)t);}
  if(ok){for(int k=0;k<3;k++)xyz[n][k]=q[k];n++;}
 }
 return n;
}
int coord(int i,int k){return i>=0&&i<n&&k>=0&&k<3?xyz[i][k]:-999;}
