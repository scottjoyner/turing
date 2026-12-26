/* Q15: bounded TQP1 reachability kernel; no allocation or external imports. */
#include <stdint.h>
#define INPUT_CAP 538u
#define NODE_CAP 128u
static uint8_t input[INPUT_CAP], output[NODE_CAP];
uint8_t *input_ptr(void) { return input; }
uint8_t *output_ptr(void) { return output; }
uint32_t input_cap(void) { return INPUT_CAP; }
int32_t reach(uint32_t len) {
    for (uint32_t i=0;i<NODE_CAP;i++) output[i]=255;
    if (len<10 || len>INPUT_CAP || input[0]!=84 || input[1]!=81 || input[2]!=80 || input[3]!=49 || input[7]!=0) return -1;
    uint32_t n=input[4], r=input[5], h=input[6], e=(uint32_t)input[8]+256u*input[9];
    if (!n || n>NODE_CAP || !r || r>16 || r>n || h>8 || e>256 || len!=10+2*e+r) return -2;
    uint32_t prev=0;
    for (uint32_t i=0;i<e;i++) {
        uint32_t a=input[10+2*i],b=input[11+2*i],k=a*128+b;
        if (a>=n || b>=n || (i && k<=prev)) return -3;
        prev=k;
    }
    uint8_t queue[NODE_CAP]; uint32_t tail=0;
    for (uint32_t i=0;i<r;i++) {
        uint8_t v=input[10+2*e+i];
        if (v>=n || (i && v<=input[9+2*e+i])) return -4;
        queue[tail++]=v;
    }
    for (uint32_t i=0;i<tail;i++) output[queue[i]]=0;
    for (uint32_t i=0;i<tail;i++) {
        uint8_t a=queue[i], d=output[a]; if (d==h) continue;
        for (uint32_t j=0;j<e;j++) {
            if (input[10+2*j]!=a) continue;
            uint8_t b=input[11+2*j];
            if (output[b]==255) { output[b]=(uint8_t)(d+1); queue[tail++]=b; }
        }
    }
    return (int32_t)n;
}
#ifdef PORTABLE_NATIVE
#include <stdio.h>
int main(void) {
    size_t n=fread(input,1,INPUT_CAP,stdin);
    if (ferror(stdin) || fgetc(stdin)!=EOF || ferror(stdin)) return 2;
    int32_t r=reach((uint32_t)n);
    if (r<0) return 2;
    return fwrite(output,1,(size_t)r,stdout)==(size_t)r?0:3;
}
#endif
