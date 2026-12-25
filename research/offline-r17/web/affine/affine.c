/* Bounded affine hierarchy and camera-space near clipping. */
#define N 256
static float m[N][12], out[12]; static int parent[N],n;
static int finite(float x){return __builtin_isfinite(x)&&x>=-1000000&&x<=1000000;}
void reset(void){n=0;}
int add(int p,float a,float b,float c,float d,float e,float f,float g,float h,float i,float j,float k,float l){float v[12]={a,b,c,d,e,f,g,h,i,j,k,l};if(n>=N||p< -1||p>=n)return -1;for(int q=0;q<12;q++)if(!finite(v[q]))return -1;for(int q=0;q<12;q++)m[n][q]=v[q];parent[n]=p;return n++;}
static int transform(int id,float *v){if(id<0||id>=n)return 0;for(int q=0;q<3;q++)if(!finite(v[q]))return 0;for(int p=id;p>=0;p=parent[p]){float t[3];for(int q=0;q<3;q++){float *r=m[p]+q*4;t[q]=r[0]*v[0]+r[1]*v[1]+r[2]*v[2]+r[3];if(!finite(t[q]))return 0;}for(int q=0;q<3;q++)v[q]=t[q];}return 1;}
int clip(int id,float ax,float ay,float az,float bx,float by,float bz,float cx,float cy,float cz,float near,float focal){float v[3][3]={{ax,ay,az},{bx,by,bz},{cx,cy,cz}},p[4][3];int count=0;if(!finite(near)||!finite(focal)||near<.001f||focal<=0)return -1;for(int i=0;i<3;i++)if(!transform(id,v[i]))return -1;for(int i=0;i<3;i++){float *a=v[i],*b=v[(i+1)%3];int ia=a[2]>=near,ib=b[2]>=near;if(ia){for(int j=0;j<3;j++)p[count][j]=a[j];count++;}if(ia!=ib){float t=(near-a[2])/(b[2]-a[2]);for(int j=0;j<2;j++)p[count][j]=a[j]+t*(b[j]-a[j]);p[count++][2]=near;}}for(int i=0;i<count;i++){float z=p[i][2];float x=64+focal*p[i][0]/z,y=64-focal*p[i][1]/z;if(!finite(x)||!finite(y)||x>10000||x< -10000||y>10000||y< -10000)return -1;out[i*3]=x;out[i*3+1]=y;out[i*3+2]=-1/z;}return count;}
float coord(int i){return i>=0&&i<12?out[i]:0;}
