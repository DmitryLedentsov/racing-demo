// Bake original, irregular water beads into reusable RGBA files. No runtime
// noise, gradients, or readback are required. The alpha is the droplet mask;
// normal RG encodes the unit water-surface normal (XY); B is optical size.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const dir=new URL('../assets/vfx/',import.meta.url),clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function chunk(type,data){const t=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);let crc=0xffffffff;for(const byte of Buffer.concat([t,data]))crc=crcTable[(crc^byte)&255]^(crc>>>8);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([head,t,data,tail]);}
function png(name,w,h,rgba){const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;const raw=Buffer.alloc((w*4+1)*h);for(let y=0;y<h;y++)rgba.copy(raw,y*(w*4+1)+1,y*w*4,(y+1)*w*4);writeFileSync(new URL(name,dir),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]));}
const tile=128,w=tile*4,h=tile*2,normal=Buffer.alloc(w*h*4),overlay=Buffer.alloc(w*h*4);
const profiles=[
 // Small pinned beads, two larger beads, two stretched sliding drops.
 [.77,.82,.025,.014,.2,0,.24],[.73,.86,.036,.018,2.4,.04,.32],[.84,.77,.033,.012,4.7,-.04,.39],[.78,.82,.04,.018,1.3,-.06,.46],
 [.80,.82,.055,.025,3.8,.07,.69],[.85,.73,.05,.024,5.3,-.09,.79],[.54,.92,.05,.029,.7,.12,.90],[.57,.91,.048,.025,2.9,-.10,1]
];
for(let i=0;i<profiles.length;i++){
 const [rx,ry,a,b,phase,skew,opticalSize]=profiles[i];
 function radius(x,y){const X=(x-skew*y*y)/rx,Y=(y-.025*Math.sin(i))/ry,t=Math.atan2(Y,X);
  return Math.hypot(X,Y)/(1+a*Math.cos(3*t+phase)+b*Math.sin(5*t-phase)+.035*Math.cos(t+2*phase));}
 const cap=(x,y)=>Math.pow(Math.max(0,1-radius(x,y)**2),.52)*.66;
 for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
  const u=(x+.5)/tile*2-1,v=(y+.5)/tile*2-1,r=radius(u,v),m=1-smooth(.96,1.015,r);
  const pos=((Math.floor(i/4)*tile+y)*w+(i%4)*tile+x)*4;
  if(m<=0)continue;
  const d=.009,gx=(cap(u+d,v)-cap(u-d,v))/(2*d),gy=(cap(u,v+d)-cap(u,v-d))/(2*d);
  const len=Math.hypot(gx,gy,1),nx=-gx/len,ny=-gy/len,nz=1/len;
  normal[pos]=Math.round(127.5+nx*127.5);normal[pos+1]=Math.round(127.5+ny*127.5);normal[pos+2]=Math.round(opticalSize*255);normal[pos+3]=Math.round(m*255);
  // A low-opacity dielectric edge and a broad asymmetric sky reflection.
  const rim=smooth(.75,.99,r)*(.12+.26*clamp(ny+.14));
  const spec=Math.pow(clamp(nx*-.38+ny*-.67+nz*.64),42)*.36;
  const sky=Math.pow(clamp(nx*-.12+ny*-.91+nz*.39),14)*.12;
  const lower=Math.pow(clamp(nx*.40+ny*.75+nz*.52),40)*.10;
  const shine=clamp(spec+sky+lower),alpha=clamp((rim+shine)*m),f=alpha>0?shine/(rim+shine):0;
  overlay[pos]=Math.round(18+f*214);overlay[pos+1]=Math.round(26+f*218);overlay[pos+2]=Math.round(36+f*215);overlay[pos+3]=Math.round(alpha*255);
 }
}
png('lens-normal.png',w,h,normal);png('lens-overlay.png',w,h,overlay);
