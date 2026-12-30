// Standalone synthetic native Blood/ALSA null-sink qualification.
// No physical playback, no production audio configuration changes.
#include "audioblend.h"
#include <alsa/asoundlib.h>
#include <math.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#define Q 128
#define FRAMES 480000
static float src[Q*2],rep[Q*2],out[Q*2];
static uint64_t now_ns(void){
 struct timespec t; clock_gettime(CLOCK_MONOTONIC,&t);
 return (uint64_t)t.tv_sec*1000000000ULL+t.tv_nsec;
}
int main(void){
 snd_pcm_t *pcm=NULL;
 int rc=snd_pcm_open(&pcm,"null",SND_PCM_STREAM_PLAYBACK,0);
 if(rc<0){fprintf(stderr,"null PCM open: %s\n",snd_strerror(rc));return 1;}
 rc=snd_pcm_set_params(pcm,SND_PCM_FORMAT_FLOAT_LE,SND_PCM_ACCESS_RW_INTERLEAVED,2,48000,0,20000);
 if(rc<0){fprintf(stderr,"null PCM params: %s\n",snd_strerror(rc));snd_pcm_close(pcm);return 2;}
 uint64_t max=0,sum=0,over=0,frames=0,calls=0;
 for(int pos=0;pos<FRAMES;pos+=Q){
  int n=FRAMES-pos<Q?FRAMES-pos:Q;
  for(int i=0;i<n*2;i++){src[i]=(float)((pos+i)%257-128)/256.0f;rep[i]=(float)((pos+i)%193-96)/192.0f;}
  uint64_t t=now_ns();
  rc=blend(pos,FRAMES,48000,src,n*2,rep,n*2,out,n*2);
  uint64_t dt=now_ns()-t; if(dt>max)max=dt;sum+=dt;if(dt>2666667)over++;
  if(rc!=n||blood_last_trap_code()!=0){fprintf(stderr,"blend failed\n");return 3;}
  for(int i=0;i<n;i++){
   int j=pos+i,edge=j<FRAMES-1-j?j:FRAMES-1-j;
   double w=edge>=48000?1.0:(double)edge/48000.0;
   for(int c=0;c<2;c++){int k=2*i+c;float expected=(float)((double)src[k]*(1.0-w)+(double)rep[k]*w);
    if(memcmp(&expected,&out[k],sizeof(float))){fprintf(stderr,"sample mismatch %d\n",j);return 4;}
   }
  }
  snd_pcm_sframes_t written=snd_pcm_writei(pcm,out,n);
  if(written!=n){fprintf(stderr,"null sink write: %ld\n",(long)written);return 5;}
  frames+=n;calls++;
 }
 snd_pcm_drain(pcm);snd_pcm_close(pcm);
 printf("{\"status\":\"PASS\",\"frames_compared\":%llu,\"frames_written\":%llu,\"calls\":%llu,\"quantum\":128,\"max_kernel_ns\":%llu,\"mean_kernel_ns\":%.2f,\"kernel_budget_overruns\":%llu,\"sink\":\"ALSA null\",\"paced\":false,\"physical_device_tested\":false}\n",(unsigned long long)frames,(unsigned long long)frames,(unsigned long long)calls,(unsigned long long)max,(double)sum/calls,(unsigned long long)over);
 return 0;
}
