// ETC1 individual-mode encoder (RGB ETC2-compatible bitstream).
// Original simple encoder: try both partitions; minimise RGB error over
// quantised base colours and all eight intensity tables, then write selectors.
// Used ONLY for opaque mobile albedo. Normal/roughness and alpha remain WebP.
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include <algorithm>
#include <cmath>
#include <climits>
static const int mod[8][4]={{2,8,-2,-8},{5,17,-5,-17},{9,29,-9,-29},{13,42,-13,-42},{18,60,-18,-60},{24,80,-24,-80},{33,106,-33,-106},{47,183,-47,-183}};
static int clip(int x){return std::max(0,std::min(255,x));}
struct Half {int err=INT_MAX,r=0,g=0,b=0,t=0;uint32_t idx=0;};
static Half half(const uint8_t rgb[16][3],int flip,int side){
 int inds[8],n=0,sum[3]={};for(int y=0;y<4;y++)for(int x=0;x<4;x++)if((flip?y/2:x/2)==side){int k=x*4+y;inds[n++]=k;for(int z=0;z<3;z++)sum[z]+=rgb[k][z];}
 int base[3];for(int c=0;c<3;c++)base[c]=(sum[c]+68)/136;
 Half best;
 for(int shift=-1;shift<=1;shift++){
  int r=std::clamp(base[0]+shift,0,15),g=std::clamp(base[1]+shift,0,15),b=std::clamp(base[2]+shift,0,15);
  for(int t=0;t<8;t++){
   int err=0;uint32_t bits=0;int colors[4][3];
   for(int a=0;a<4;a++){colors[a][0]=clip(r*17+mod[t][a]);colors[a][1]=clip(g*17+mod[t][a]);colors[a][2]=clip(b*17+mod[t][a]);}
   for(int i=0;i<8;i++){int k=inds[i],e=INT_MAX,s=0;
    for(int a=0;a<4;a++){int dr=rgb[k][0]-colors[a][0],dg=rgb[k][1]-colors[a][1],db=rgb[k][2]-colors[a][2],v=dr*dr+dg*dg+db*db;if(v<e){e=v;s=a;}}
    err+=e;if(err>=best.err)break;
    bits|=uint32_t(s&1)<<k;bits|=uint32_t(s>>1)<<(k+16);
   }
   if(err<best.err)best={err,r,g,b,t,bits};
  }
 }
 return best;
}
int main(int argc,char**argv){
 if(argc!=3)return 1;int w=atoi(argv[1]),h=atoi(argv[2]);if(w<1||h<1)return 2;
 std::vector<uint8_t> in(size_t(w)*h*3);if(fread(in.data(),1,in.size(),stdin)!=in.size())return 3;
 for(int y=0;y<h;y+=4)for(int x=0;x<w;x+=4){
  uint8_t rgb[16][3];for(int i=0;i<4;i++)for(int j=0;j<4;j++)for(int c=0;c<3;c++)rgb[i*4+j][c]=in[(std::min(y+j,h-1)*w+std::min(x+i,w-1))*3+c];
  int err=INT_MAX;uint64_t best=0;
  for(int flip=0;flip<2;flip++){Half a=half(rgb,flip,0),b=half(rgb,flip,1);if(a.err+b.err>=err)continue;err=a.err+b.err;
   best=(uint64_t(a.r)<<60)|(uint64_t(b.r)<<56)|(uint64_t(a.g)<<52)|(uint64_t(b.g)<<48)|(uint64_t(a.b)<<44)|(uint64_t(b.b)<<40)|(uint64_t(a.t)<<37)|(uint64_t(b.t)<<34)|(uint64_t(flip)<<32)|(a.idx|b.idx);
  }
  for(int i=7;i>=0;i--)putchar((best>>(i*8))&255);
 }
}
