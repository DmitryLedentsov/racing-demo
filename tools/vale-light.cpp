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
#include <filesystem>
#include <iomanip>
#include <sstream>
#include <stdexcept>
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
 void load(string s){auto a=read(s);data=WebPDecodeRGBA(a.data(),a.size(),&w,&h);assert(data);}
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
 float a=(clamp(x,-216.f,215.999f)+216)/1.125f,b=(clamp(z,-216.f,7991.999f)+216)/1.125f;
 int i=int(a),j=int(b);a-=i;b-=j;
 float *p=&heights[j][i],*q=&heights[j+1][i];
 return a+b<=1?p[0]*(1-a-b)+p[1]*a+q[0]*b:q[1]*(a+b-1)+p[1]*(1-b)+q[0]*(1-a);
}
void raster(float *depth,Vertex a,Vertex b,Vertex c,int tex,int width=W,int height=H){
 float dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z,det=dx*ez-ex*dz;
 if(abs(det)<.00001f)return;
 int x0=max(0,int(ceil(min({a.x,b.x,c.x})))),x1=min(width-1,int(floor(max({a.x,b.x,c.x}))));
 int z0=max(0,int(ceil(min({a.z,b.z,c.z})))),z1=min(height-1,int(floor(max({a.z,b.z,c.z}))));
 dx/=det;dz/=det;ex/=det;ez/=det;
 for(int j=z0;j<=z1;j++)for(int i=x0;i<=x1;i++){
  float u=(i-a.x)*ez-(j-a.z)*ex,v=(j-a.z)*dx-(i-a.x)*dz,w=1-u-v;
  if(u<0||v<0||w<0)continue;
  float y=u*b.y+v*c.y+w*a.y;float &d=depth[j*width+i];
  if(y<=d)continue;
  if(!tex||alpha[tex].solid(u*b.u+v*c.u+w*a.u,u*b.v+v*c.v+w*a.v))d=y;
 }
}
// Ultra stores independently compressed sectors and a compact full-route
// cover grid. The runtime keeps only five 8192 x 4096 sun layers resident.
namespace Ultra{
 const int sw=8192,sh=4096,aw=1024,ah=512,cw=512,ch=256;
 const float cross=300.f,length=96.f,range=150.f,softness=.12f,projectScale=40.f;
 const int blurX=3,blurZ=5,guard=2*blurZ;
 void save(const string& path,const vector<Byte>& data){
  auto file=gzopen(path.c_str(),"wb6");if(!file)throw runtime_error("Cannot open "+path);size_t pos=0;
  while(pos<data.size()){unsigned n=min<size_t>(data.size()-pos,1<<25);if(gzwrite(file,data.data()+pos,n)!=int(n)){gzclose(file);throw runtime_error("Cannot write "+path);}pos+=n;}
  if(gzclose(file)!=Z_OK)throw runtime_error("Cannot close "+path);
 }
 // Two separable box passes approximate a soft tent penumbra in world units.
 // Guard rows ensure identical filtering on both ends of a sector seam.
 void blur(vector<Byte>& mask,int width,int height,int radius,bool vertical){
  vector<Byte> out(mask.size());const int lines=vertical?width:height,extent=vertical?height:width,diameter=2*radius+1;
  #pragma omp parallel for num_threads(4)
  for(int line=0;line<lines;line++){
   auto at=[&](int i){return vertical?i*width+line:line*width+i;};
   int sum=0;for(int k=-radius;k<=radius;k++)sum+=mask[at(clamp(k,0,extent-1))];
   for(int i=0;i<extent;i++){
    out[at(i)]=Byte((sum+diameter/2)/diameter);
    sum+=mask[at(min(extent-1,i+radius+1))]-mask[at(max(0,i-radius))];
   }
  }
  mask.swap(out);
 }
 void bake(const string& output,bool pines,const vector<Byte>& models,const vector<Part> *parts,const Instance *list,const Instance *end){
  filesystem::create_directories(output);filesystem::remove(output+"manifest.json");
  float minY=1e9,maxY=-1e9;
  for(int j=0;j<lines;j++)for(int i=0;i<cols;i++){minY=min(minY,heights[j][i]);maxY=max(maxY,heights[j][i]);}
  vector<Byte> cover(rows*cw*ch*3);
  for(int layer=0;layer<rows;layer++){
   const float mid=layer*length-48.f;
   float minX=1e9,maxX=-1e9;
   for(float z=mid-52;z<=mid+52;z+=.5f){minX=min(minX,center(z)-cross*.5f);maxX=max(maxX,center(z)+cross*.5f);}
   // Project only receiver coordinates and a small border. Casters can be
   // anywhere within the 150 m region; triangles are clipped by this raster.
   const float ox=floorf(max(-216.f,minX-5)-sx*maxY),oz=floorf(mid-53-sz*minY);
   const int width=int(ceilf((min(216.f,maxX+5)-sx*minY-ox)*projectScale))+4;
   const int height=int(ceilf((mid+53-sz*maxY-oz)*projectScale))+4;
   vector<float> depth(size_t(width)*height,-10000.f);
   auto project=[&](float x,float y,float z,float u=0,float v=0){return Vertex{(x-sx*y-ox)*projectScale,(z-sz*y-oz)*projectScale,y,u,v};};
   auto draw=[&](Vertex a,Vertex b,Vertex c,int tex){raster(depth.data(),a,b,c,tex,width,height);};
   for(int j=0;j<lines-1;j++){
    float z=j*1.125f-216;if(abs(z-mid)>length*.5f+range+12)continue;
    for(int i=0;i<cols-1;i++){
     auto v=[&](int x,int q){return project(x*1.125f-216,heights[q][x],q*1.125f-216);};
     auto a=v(i,j),b=v(i+1,j),c=v(i,j+1),d=v(i+1,j+1);draw(a,b,c,0);draw(b,c,d,0);
    }
   }
   vector<Vertex> vertices;
   for(auto it=list;it!=end;it++){
    const float *m=it->m;if(abs(m[14]-mid)>length*.5f+range+20||m[12]<minX-range-20||m[12]>maxX+range+20)continue;
    for(const auto &part:parts[int(it->type)]){
     const auto v=(const float*)(models.data()+part.vo);const auto ind=(const int*)(models.data()+part.io);vertices.resize(part.n);
     for(int k=0;k<part.n;k++){const float *p=v+k*8;vertices[k]=project(m[0]*p[0]+m[8]*p[2]+m[12],m[5]*p[1]+m[13],m[2]*p[0]+m[10]*p[2]+m[14],p[6],p[7]);}
     for(int k=0;k<part.count;k+=3)draw(vertices[ind[k]],vertices[ind[k+1]],vertices[ind[k+2]],part.tex);
    }
   }
   auto visibility=[&](float x,float z){
    if(x<-216||x>=216||z<-216||z>=7992)return 1.f;
    float y=::height(x,z);auto p=project(x,y,z);int i=roundf(p.x),j=roundf(p.z);
    if(i<0||i>=width||j<0||j>=height)return 1.f;
    return depth[size_t(j)*width+i]<y+.098f?1.f:0.f;
   };
   const int padded=sh+2*guard;
   vector<Byte> soft(size_t(sw)*padded);
   #pragma omp parallel for num_threads(4)
   for(int j=0;j<padded;j++){
    const float z=mid+(j-guard-(sh-1)*.5f)*length/sh,c=center(z);
    for(int i=0;i<sw;i++)soft[size_t(j)*sw+i]=Byte(255*visibility(c+(i-(sw-1)*.5f)*cross/sw,z));
   }
   for(int pass=0;pass<2;pass++){blur(soft,sw,padded,blurX,false);blur(soft,sw,padded,blurZ,true);}
   const size_t sunBytes=size_t(sw)*sh;
   vector<Byte> sector(sunBytes+size_t(aw)*ah*2);copy_n(soft.data()+size_t(guard)*sw,sunBytes,sector.begin());
   // Diffuse visibility / ground bounce at higher resolution across the full strip.
   #pragma omp parallel for num_threads(4)
   for(int j=0;j<ah;j++){
    float z=mid+(j-(ah-1)*.5f)*length/ah;
    for(int i=0;i<aw;i++){
     float x=center(z)+(i-(aw-1)*.5f)*cross/aw,y=::height(x,z),occ=0,bounce=0;
     for(int d=0;d<8;d++){
      float dx=cosf(d*.7853981634f),dz=sinf(d*.7853981634f),slope=0;
      for(float r:{1.125f,2.25f,4.5f,9.f,18.f})slope=max(slope,(::height(x+dx*r,z+dz*r)-y-.06f)/r);
      occ+=slope*slope/(1+slope*slope);bounce+=visibility(x+dx*3.1f,z+dz*3.1f)*(.5f+min(slope,1.f));
     }
     float a=(clamp(x,-216.f,215.999f)+216)/1.125f,b=(clamp(z,-216.f,7991.999f)+216)/1.125f;int k=int(a),l=int(b);a-=k;b-=l;
     auto f=[&](int r){return (1-a)*objects[r][k]+a*objects[r][k+1];};
     float ao=expf(-((1-b)*f(l)+b*f(l+1)))*(1-.8f*occ/8);
     size_t at=sunBytes+(size_t(j)*aw+i)*2;sector[at]=roundf(255*clamp(ao,0.f,1.f));sector[at+1]=roundf(255*min(1.f,bounce/8));
    }
   }
   #pragma omp parallel for num_threads(4)
   for(int j=0;j<ch;j++)for(int i=0;i<cw;i++){
    unsigned sum=0,amb=0,bounce=0;
    for(int y=0;y<sh/ch;y++)for(int x=0;x<sw/cw;x++)sum+=sector[size_t(j*(sh/ch)+y)*sw+i*(sw/cw)+x];
    for(int y=0;y<ah/ch;y++)for(int x=0;x<aw/cw;x++){size_t at=sunBytes+(size_t(j*(ah/ch)+y)*aw+i*(aw/cw)+x)*2;amb+=sector[at];bounce+=sector[at+1];}
    size_t at=((size_t(layer)*ch+j)*cw+i)*3;cover[at]=Byte(sum/((sw/cw)*(sh/ch)));cover[at+1]=Byte(amb/((aw/cw)*(ah/ch)));cover[at+2]=Byte(bounce/((aw/cw)*(ah/ch)));
   }
   ostringstream name;name<<output<<"sector-"<<setw(2)<<setfill('0')<<layer<<".bin";save(name.str(),sector);
   cout<<"Ultra sector "<<layer+1<<"/"<<rows<<endl;
  }
  save(output+"cover.bin",cover);
  ofstream manifest(output+"manifest.json");manifest<<"{\"version\":1,\"width\":8192,\"height\":4096,\"span\":300,\"sectorLength\":96,\"layers\":82,\"ambientWidth\":1024,\"ambientHeight\":512,\"coverWidth\":512,\"coverHeight\":256,\"range\":150,\"softness\":0.12,\"resident\":5,\"probeSize\":256,\"treeStyle\":\""<<(pines?"ponderosa":"original")<<"\"}\n";
 }
}
int main(int argc,char**argv){
 string root=string(argc>1?argv[1]:".vale-build")+"/";
 bool pines=argc>2&&string(argv[2]).rfind("--",0)!=0,ultra=false;
 string output=pines?string(argv[2])+"/":"assets/vale/";
 for(int i=2;i<argc;i++){string arg=argv[i];if(arg=="--ultra")ultra=true;if(arg=="--original")pines=false;if(arg=="--ponderosa")pines=true;}
 if(ultra)output+="ultra/";
 auto grid=read(root+"grid"),models=read(filesystem::exists(root+"models.bin")?root+"models.bin":"assets/forest/models.bin"),instances=read(root+"instances");
 route=(float*)grid.data();auto g=(short*)(route+4*15361);
 for(int j=0;j<114;j++)for(int i=0;i<6;i++)for(int x=0;x<=64;x++)for(int z=0;z<=64;z++)
  heights[j*64+z][i*64+x]=*g++/800.f;
 ifstream blocks(root+"models");Part p;vector<Part> parts[11];
 while(blocks>>p.type>>p.vo>>p.n>>p.io>>p.count>>p.tex)parts[p.type].push_back(p);
 alpha[1].load(pines?"assets/vale/pines/ponderosa_foliage.webp":"assets/forest/pine_foliage.webp");
 if(!pines)alpha[2].load("assets/forest/fir_foliage.webp");
 auto list=(Instance*)instances.data(),end=list+instances.size()/sizeof(Instance);
 // Contact and diffuse canopy extinction. Sample across tile boundaries.
 for(auto it=list;it!=end;it++){
  auto m=it->m;float x=m[12],z=m[14],size=m[5];bool tree=it->type<5;
  float radius=tree?size*(pines?.30f:.4f):size*.84f;
  for(int j=max(0,int((z+216-radius)/1.125));j<lines&&j*1.125f<z+216+radius;j++)
  for(int i=max(0,int((x+216-radius)/1.125));i<cols&&i*1.125f<x+216+radius;i++){
   float dx=i*1.125f-216-x,dz=j*1.125f-216-z,t=(dx*dx+dz*dz)/(radius*radius);
   if(t<1)objects[j][i]+=(tree?.23f:.72f)*(1-t)*(1-t)+(tree?.43f*expf(-t*28):0);
  }
 }
 if(ultra){Ultra::bake(output,pines,models,parts,list,end);return 0;}
 const int stride=1024*2048/8;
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
    if(depth[iz*W+ix]<y+.098f)masks[layer*stride+j*128+i/8]|=1<<(i%8);
   }
  }
 }
 // Capture diffuse visibility over eight horizons and a local, single-bounce
 // approximation from the neighbouring sunlit ground. Store at 0.375 m.
 const int w=128,h=256;
 vector<Byte> ambient(rows*w*h*2);
 #pragma omp parallel for num_threads(4)
 for(int j=0;j<rows*h;j++){
  float z=-96+(j+.5f)*.375f;
  for(int i=0;i<w;i++){
   float x=center(z)+(i-63.5f)*.375f,y=height(x,z),occ=0,bounce=0;
   for(int d=0;d<8;d++){
    float dx=cosf(d*.7853981634f),dz=sinf(d*.7853981634f),slope=0;
    for(float r:{1.125f,2.25f,4.5f,9.f,18.f})slope=max(slope,(height(x+dx*r,z+dz*r)-y-.06f)/r);
    occ+=slope*slope/(1+slope*slope);
    int row=clamp(int(j*8+4+dz*66),0,rows*2048-1),col=clamp(int(i*8+4+dx*66),0,1023);
    bounce+=((masks[row*128+col/8]>>(col%8))&1)*(.5f+min(slope,1.f));
   }
   float a=(x+216)/1.125f,b=(z+216)/1.125f;int k=int(a),l=int(b);a-=k;b-=l;
   auto f=[&](int r){return (1-a)*objects[r][k]+a*objects[r][k+1];};
   float ao=expf(-((1-b)*f(l)+b*f(l+1)))*(1-.8f*occ/8);
   ambient[(j*w+i)*2]=roundf(255*ao);
   ambient[(j*w+i)*2+1]=roundf(255*min(1.f,bounce/8));
  }
 }
 auto save=[](const string& path,const auto&data){
  auto file=gzopen(path.c_str(),"wb6");assert(file);int n=gzwrite(file,data.data(),data.size());assert(n==int(data.size()));gzclose(file);
 };
 save(output+"sun.bin",masks);save(output+"ambient.bin",ambient);
}
