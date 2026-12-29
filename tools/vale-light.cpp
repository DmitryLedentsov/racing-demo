// Fixed sun projection for Vale. Build from the project root:
// g++ -O3 -std=c++17 -fopenmp tools/vale-light.cpp -l:libwebp.so.7 -lz -o .vale-build/light
// .vale-build/light .vale-build
#include <algorithm>
#include <cmath>
#include <vector>
#include <fstream>
#include <iostream>
#include <string>
#include <cassert>
#include <zlib.h>
using namespace std;
extern "C" unsigned char* WebPDecodeRGBA(const unsigned char*,size_t,int*,int*);
using Byte=unsigned char;
vector<Byte> read(string path){
 ifstream in(path,ios::binary|ios::ate);assert(in);
 vector<Byte> data(in.tellg()); in.seekg(0);in.read((char*)data.data(),data.size());return data;
}
struct Alpha{
 int w,h;Byte *data;
 void load(string s){auto a=read("assets/forest/"+s+"_foliage.webp");data=WebPDecodeRGBA(a.data(),a.size(),&w,&h);assert(data);}
 bool solid(float u,float v) const{
  return data[4*(clamp(int((1-v)*h),0,h-1)*w+clamp(int(u*w),0,w-1))+3]>109;
 }
} alpha[3];
struct Part{int type,vo,n,io,count,tex;};
struct Instance{float type,m[16];};
struct Vertex{float x,z,y,u,v;};
const float sx=67.f/66,sz=-34.f/66;
const int W=4096,H=3584,S=24,rows=82;
const int cols=385,lines=7297;
float heights[lines][cols],objects[lines][cols],light[lines][cols];
float *route;
float center(float z){
 const float t=clamp((z-4)*2,0.f,15360.f);int i=min(15359,int(t));
 return route[4*i]+(t-i)*(route[4*i+4]-route[4*i]);
}
float height(float x,float z){
 float a=(x+216)/1.125f,b=(z+216)/1.125f;
 int i=int(a),j=int(b);a-=i;b-=j;
 float *p=&heights[j][i],*q=&heights[j+1][i];
 return a+b<=1?p[0]*(1-a-b)+p[1]*a+q[0]*b:q[1]*(a+b-1)+p[1]*(1-b)+q[0]*(1-a);
}
void raster(float *depth,Vertex a,Vertex b,Vertex c,int tex){
 float dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z,det=dx*ez-ex*dz;
 if(abs(det)<.00001f)return;
 int x0=max(0,int(ceil(min({a.x,b.x,c.x})))),x1=min(W-1,int(floor(max({a.x,b.x,c.x}))));
 int z0=max(0,int(ceil(min({a.z,b.z,c.z})))),z1=min(H-1,int(floor(max({a.z,b.z,c.z}))));
 dx/=det;dz/=det;ex/=det;ez/=det;
 for(int j=z0;j<=z1;j++)for(int i=x0;i<=x1;i++){
  float u=(i-a.x)*ez-(j-a.z)*ex,v=(j-a.z)*dx-(i-a.x)*dz,w=1-u-v;
  if(u<0||v<0||w<0)continue;
  float y=u*b.y+v*c.y+w*a.y;float &d=depth[j*W+i];
  if(y<=d)continue;
  if(!tex||alpha[tex].solid(u*b.u+v*c.u+w*a.u,u*b.v+v*c.v+w*a.v))d=y;
 }
}
int main(int argc,char**argv){
 string root=string(argc>1?argv[1]:".vale-build")+"/";
 auto grid=read(root+"grid"),models=read("assets/forest/models.bin"),instances=read(root+"instances");
 route=(float*)grid.data();auto g=(short*)(route+4*15361);
 for(int j=0;j<114;j++)for(int i=0;i<6;i++)for(int x=0;x<=64;x++)for(int z=0;z<=64;z++)
  heights[j*64+z][i*64+x]=*g++/800.f;
 ifstream blocks(root+(argc>2&&string(argv[2])=="ultra"?"models-ultra":"models"));Part p;vector<Part> parts[11];
 while(blocks>>p.type>>p.vo>>p.n>>p.io>>p.count>>p.tex)parts[p.type].push_back(p);
 alpha[1].load("pine");alpha[2].load("fir");
 auto list=(Instance*)instances.data(),end=list+instances.size()/sizeof(Instance);
 // Contact and diffuse canopy extinction. Sample across tile boundaries.
 for(auto it=list;it!=end;it++){
  auto m=it->m;float x=m[12],z=m[14],size=m[5];bool tree=it->type<5;
  float radius=tree?size*.4f:size*.84f;
  for(int j=max(0,int((z+216-radius)/1.125));j<lines&&j*1.125f<z+216+radius;j++)
  for(int i=max(0,int((x+216-radius)/1.125));i<cols&&i*1.125f<x+216+radius;i++){
   float dx=i*1.125f-216-x,dz=j*1.125f-216-z,t=(dx*dx+dz*dz)/(radius*radius);
   if(t<1)objects[j][i]+=(tree?.23f:.72f)*(1-t)*(1-t)+(tree?.43f*expf(-t*28):0);
  }
 }
 const bool ultra=argc>2&&string(argv[2])=="ultra";
 const int stride=1024*2048/(ultra?1:8);
 // Fixed disk pattern. Estimate blocker depth separately so the
 // penumbra also reaches receivers on the lit side of a silhouette.
 float u[32],v[32];
 for(int k=0;k<32;k++){
  float r=sqrtf((k+.5f)/32),angle=k*2.39996323f;
  u[k]=r*cosf(angle);v[k]=r*sinf(angle);
 }
 vector<Byte> masks(stride*rows);
 #pragma omp parallel for schedule(dynamic) num_threads(4)
 for(int layer=0;layer<rows;layer++){
  float mid=layer*96-48,origin=roundf(center(mid)-sx*height(center(mid),mid)),oz=roundf(mid-sz*height(center(mid),mid));
  vector<float> depth(W*H,-100.f);
  auto project=[&](float x,float y,float z,float u=0,float v=0){
   return Vertex{(x-sx*y-origin)*S+W/2,(z-sz*y-oz)*S+H/2,y,u,v};
  };
  for(int j=0;j<lines-1;j++){
   float z=j*1.125f-216;if(abs(z-mid)>100)continue;
   for(int i=0;i<cols-1;i++){
    auto vertex=[&](int a,int b){return project(a*1.125f-216,heights[b][a],b*1.125f-216);};
    auto a=vertex(i,j),b=vertex(i+1,j),c=vertex(i,j+1),d=vertex(i+1,j+1);
    raster(depth.data(),a,b,c,0);raster(depth.data(),b,c,d,0);
   }
  }
  vector<Vertex> vertices;
  for(auto it=list;it!=end;it++){
   float *m=it->m;
   if(abs(m[14]-mid)>90||abs(m[12]-center(mid))>108)continue;
   for(const auto &part:parts[int(it->type)]){
    auto v=(float*)(models.data()+part.vo);auto ind=(int*)(models.data()+part.io);
    vertices.resize(part.n);
    for(int k=0;k<part.n;k++,v+=8)
     vertices[k]=project(m[0]*v[0]+m[8]*v[2]+m[12],m[5]*v[1]+m[13],m[2]*v[0]+m[10]*v[2]+m[14],v[6],v[7]);
    for(int k=0;k<part.count;k+=3)raster(depth.data(),vertices[ind[k]],vertices[ind[k+1]],vertices[ind[k+2]],part.tex);
   }
  }
  for(int j=0;j<2048;j++){
   float z=mid+(j-1023.5f)*96/2048,c=center(z);
   for(int i=0;i<1024;i++){
    float x=c+(i-511.5f)*48/1024,y=height(x,z);auto p=project(x,y,z);
    int ix=roundf(p.x),iz=roundf(p.z);
    assert(ix>=0&&ix<W&&iz>=0&&iz<H);
    if(ultra){
     assert(ix>=10&&ix<W-10&&iz>=10&&iz<H-10);
     auto blocker=[&](int a,int b){return depth[b*W+a]-y;};
     float gap=0;int hits=0;
     for(int k=0;k<32;k+=3){
      float d=blocker(ix+int(roundf(5*u[k])),iz+int(roundf(5*v[k])));
      if(d>.32f){gap+=d;hits++;}
     }
     float radius=hits?clamp(.84f+.32f*gap/hits,.84f,7.f):.84f;
     int lit=0;
     for(int k=0;k<32;k++){
      float d=blocker(int(p.x+.5f+radius*u[k]),int(p.z+.5f+radius*v[k]));
      lit+=d<.098f;
     }
     masks[layer*stride+j*1024+i]=(lit*255+16)/32;
    }else if(depth[iz*W+ix]<y+.098f)masks[layer*stride+j*128+i/8]|=1<<(i%8);
   }
  }
 }
 // Capture diffuse visibility over eight horizons and a local, single-bounce
 // approximation from the neighbouring sunlit ground. Store at 0.375 m.
 const int w=ultra?256:128,h=w*2,dirs=ultra?16:8,ratio=1024/w;
 const float pitch=48.f/w;
 vector<Byte> ambient(rows*w*h*2);
 #pragma omp parallel for num_threads(4)
 for(int j=0;j<rows*h;j++){
  float z=-96+(j+.5f)*pitch;
  for(int i=0;i<w;i++){
   float x=center(z)+(i+.5f-w*.5f)*pitch,y=height(x,z),occ=0,bounce=0;
   for(int d=0;d<dirs;d++){
    float dx=cosf(d*(6.283185307f/dirs)),dz=sinf(d*(6.283185307f/dirs)),slope=0;
    for(float r:{1.125f,2.25f,4.5f,9.f,18.f})slope=max(slope,(height(x+dx*r,z+dz*r)-y-.06f)/r);
    occ+=slope*slope/(1+slope*slope);
    int row=clamp(int(j*ratio+ratio/2+dz*66),0,rows*2048-1),col=clamp(int(i*ratio+ratio/2+dx*66),0,1023);
    bounce+=(ultra?masks[row*1024+col]/255.f:float((masks[row*128+col/8]>>(col%8))&1))*(.5f+min(slope,1.f));
   }
   float a=(x+216)/1.125f,b=(z+216)/1.125f;int k=int(a),l=int(b);a-=k;b-=l;
   auto f=[&](int r){return (1-a)*objects[r][k]+a*objects[r][k+1];};
   float ao=expf(-((1-b)*f(l)+b*f(l+1)))*(1-.8f*occ/dirs);
   ambient[(j*w+i)*2]=roundf(255*ao);
   ambient[(j*w+i)*2+1]=roundf(255*min(1.f,bounce/dirs));
  }
 }
 auto save=[](const char* path,const auto&data){
  auto file=gzopen(path,"wb6");assert(file);int n=gzwrite(file,data.data(),data.size());assert(n==int(data.size()));gzclose(file);
 };
 if(ultra){save("assets/vale/ultra-sun.bin",masks);save("assets/vale/ultra-ambient.bin",ambient);return 0;}
 save("assets/vale/sun.bin",masks);save("assets/vale/ambient.bin",ambient);
}
