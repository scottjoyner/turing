/* Fixed-capacity tensor graph: append-only DAG, no host pointers. */
#define N 32
#define CAP 256
static float values[N][CAP];
static int rows[N],cols[N],op[N],left[N],right[N],count,ready;
void reset(void){count=0;ready=0;}
int input(int r,int c){if(count==N||r<1||c<1||r>16||c>16)return -1;int i=count++;rows[i]=r;cols[i]=c;op[i]=0;for(int j=0;j<r*c;j++)values[i][j]=0;ready=0;return i;}
int set(int i,int j,float v){if(i<0||i>=count||op[i]||j<0||j>=rows[i]*cols[i]||!__builtin_isfinite(v))return -1;values[i][j]=v;ready=0;return 0;}
int add_node(int kind,int a,int b){if(count==N||a<0||b<0||a>=count||b>=count||kind<1||kind>2)return -1;if(kind==1?(rows[a]!=rows[b]||cols[a]!=cols[b]):cols[a]!=rows[b])return -1;int i=count++;op[i]=kind;left[i]=a;right[i]=b;rows[i]=rows[a];cols[i]=cols[b];ready=0;return i;}
int run(void){ready=0;for(int i=0;i<count;i++){if(!op[i])continue;int a=left[i],b=right[i];for(int r=0;r<rows[i];r++)for(int c=0;c<cols[i];c++){int j=r*cols[i]+c;float s=0;if(op[i]==1)s=values[a][j]+values[b][j];else for(int k=0;k<cols[a];k++)s+=values[a][r*cols[a]+k]*values[b][k*cols[b]+c];if(!__builtin_isfinite(s))return -1;values[i][j]=s;}}ready=1;return 0;}
float get(int i,int j){if(!ready||i<0||i>=count||j<0||j>=rows[i]*cols[i])return __builtin_nanf("");return values[i][j];}
