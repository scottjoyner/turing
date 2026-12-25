/* Bounded depth-frame fusion. Camera-to-world rigid transform supplied by host. */
#include <stdint.h>
#define N 32
static uint16_t vox[N*N*N];
static float depth[64*64];
static float pose[12];
static int face_n;
static int finite(float x){return __builtin_isfinite(x);}
void reset(void){face_n=0;for(int i=0;i<N*N*N;i++)vox[i]=0;}
int put_depth(int i,float d){if(i<0||i>=4096||!finite(d)||d<0)return -1;depth[i]=d;return 0;}
int put_pose(int i,float v){if(i<0||i>=12||!finite(v))return -1;pose[i]=v;return 0;}
int count(int x,int y,int z){if(x<0||x>=N||y<0||y>=N||z<0||z>=N)return -1;return vox[(z*N+y)*N+x];}
int fuse(int w,int h,float fx,float fy,float cx,float cy,float cell){
 if(w<1||w>64||h<1||h>64||!finite(fx)||!finite(fy)||!finite(cx)||!finite(cy)||!finite(cell)||fx<=0||fy<=0||cell<=0)return -1;
 face_n=0;
 int accepted=0;
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
 float d=depth[y*w+x];if(d<=0)continue;
 float p[3]={(x-cx)*d/fx,(y-cy)*d/fy,d};int q[3];int ok=1;
 for(int k=0;k<3;k++){float v=(pose[k*4]*p[0]+pose[k*4+1]*p[1]+pose[k*4+2]*p[2]+pose[k*4+3])/cell+16; if(!finite(v)||v<0||v>=N){ok=0;break;}q[k]=(int)v;}
 if(ok){uint16_t *v=&vox[(q[2]*N+q[1])*N+q[0]];if(*v<65535)(*v)++;accepted++;}
 }return accepted;
}
/* Aggregate occupancy at aligned power-of-two resolution. */
int coarse(int x,int y,int z,int level){if(level<0||level>5)return -1;int s=1<<level;if(x<0||y<0||z<0||x>=N/s||y>=N/s||z>=N/s)return -1;int n=0;for(int k=z*s;k<(z+1)*s;k++)for(int j=y*s;j<(y+1)*s;j++)for(int i=x*s;i<(x+1)*s;i++)n+=count(i,j,k)>0;return n;}
/* Bounded exposed-face extraction; six faces per cell maximum. */
static uint32_t faces[32*32*32*6];

int extract_surface(void){face_n=0;const int dx[]={-1,1,0,0,0,0},dy[]={0,0,-1,1,0,0},dz[]={0,0,0,0,-1,1};
 for(int z=0;z<N;z++)for(int y=0;y<N;y++)for(int x=0;x<N;x++)if(count(x,y,z)>0)for(int d=0;d<6;d++)if(count(x+dx[d],y+dy[d],z+dz[d])<=0)faces[face_n++]=(uint32_t)(x|(y<<5)|(z<<10)|(d<<15));return face_n;}
int surface_count(void){return face_n;}
int surface_coord(int i,int axis){if(i<0||i>=face_n||axis<0||axis>3)return -1;return (faces[i]>>(axis*5))&31;}
