/* R34: sparse per-frame staging, widened counters, one projection pass per append. */
#include <stdint.h>
#define N 32
#define CELLS (N*N*N)
#define MAX_COUNT 65536u
static uint32_t vox[CELLS];
static uint16_t delta[CELLS], touched[4096];
static float depth[4096],pose[12];
static unsigned char seen[4096];
static unsigned pose_mask;
static int touched_n,phase,face_n;
static int finite(float x){return __builtin_isfinite(x);}
void abort_frame(void){for(int i=0;i<touched_n;i++)delta[touched[i]]=0;touched_n=0;phase=0;face_n=0;}
void reset(void){abort_frame();for(int i=0;i<CELLS;i++)vox[i]=0;}
int begin_frame(void){if(phase)return -1;for(int i=0;i<4096;i++)seen[i]=0;pose_mask=0;phase=1;return 0;}
int put_depth(int i,float d){if(phase!=1||i<0||i>=4096||!finite(d)||d<0||d>128)return -1;depth[i]=d;seen[i]=1;return 0;}
int put_pose(int i,float v){if(phase!=1||i<0||i>=12||!finite(v)||v< -128||v>128)return -1;pose[i]=v;pose_mask|=1u<<i;return 0;}
int count(int x,int y,int z){if(x<0||x>=N||y<0||y>=N||z<0||z>=N)return -1;int i=(z*N+y)*N+x;return (int)(vox[i]+(phase==2?delta[i]:0));}
int stage_frame(int w,int h,float fx,float fy,float cx,float cy,float cell){
 if(phase!=1)return -1;
 if(w<1||w>64||h<1||h>64||!finite(fx)||!finite(fy)||!finite(cx)||!finite(cy)||!finite(cell)||fx<1||fx>4096||fy<1||fy>4096||cx< -64||cx>128||cy< -64||cy>128||cell<.125f||cell>4||pose_mask!=4095u){abort_frame();return -1;}
 for(int i=0;i<w*h;i++)if(!seen[i]){abort_frame();return -1;}
 int accepted=0;
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
 float d=depth[y*w+x];if(d<=0)continue;
 float p[3]={(x-cx)*d/fx,(y-cy)*d/fy,d};int q[3];int ok=1;
 for(int k=0;k<3;k++){float v=(pose[k*4]*p[0]+pose[k*4+1]*p[1]+pose[k*4+2]*p[2]+pose[k*4+3])/cell+16;if(!finite(v)||v<0||v>=N){ok=0;break;}q[k]=(int)v;}
 if(ok){int i=(q[2]*N+q[1])*N+q[0];if(vox[i]+delta[i]>=MAX_COUNT){abort_frame();return -2;}if(!delta[i])touched[touched_n++]=(uint16_t)i;delta[i]++;accepted++;}
 }
 phase=2;face_n=0;return accepted;
}
int commit_frame(void){if(phase!=2)return -1;for(int i=0;i<touched_n;i++)vox[touched[i]]+=delta[touched[i]];abort_frame();return 0;}
/* Aggregate occupancy at aligned power-of-two resolution. */
int coarse(int x,int y,int z,int level){if(level<0||level>5)return -1;int s=1<<level;if(x<0||y<0||z<0||x>=N/s||y>=N/s||z>=N/s)return -1;int n=0;for(int k=z*s;k<(z+1)*s;k++)for(int j=y*s;j<(y+1)*s;j++)for(int i=x*s;i<(x+1)*s;i++)n+=count(i,j,k)>0;return n;}
/* Bounded exposed-face extraction; six faces per cell maximum. */
static uint32_t faces[32*32*32*6];

int extract_surface(void){face_n=0;const int dx[]={-1,1,0,0,0,0},dy[]={0,0,-1,1,0,0},dz[]={0,0,0,0,-1,1};
 for(int z=0;z<N;z++)for(int y=0;y<N;y++)for(int x=0;x<N;x++)if(count(x,y,z)>0)for(int d=0;d<6;d++)if(count(x+dx[d],y+dy[d],z+dz[d])<=0)faces[face_n++]=(uint32_t)(x|(y<<5)|(z<<10)|(d<<15));return face_n;}
int surface_count(void){return face_n;}
int surface_coord(int i,int axis){if(i<0||i>=face_n||axis<0||axis>3)return -1;return (faces[i]>>(axis*5))&31;}
