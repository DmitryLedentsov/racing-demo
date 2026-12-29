import * as T from 'three';
const KTX_MAGIC=[0xab,75,84,88,32,49,49,0xbb,13,10,26,10];
// A restricted KTX1 reader for assets shipped by the project. Reject malformed
// headers / incomplete mipmaps and fall back to the original WebP.
export function parseForestETC2(buffer){
 const d=new DataView(buffer);
 if(d.byteLength<64||KTX_MAGIC.some((v,i)=>d.getUint8(i)!==v)||d.getUint32(12,true)!==0x04030201)throw Error('Invalid KTX header');
 const u=i=>d.getUint32(i,true),w=u(36),h=u(40),levels=u(56);
 if(u(16)!==0||u(20)!==1||u(24)!==0||u(28)!==0x9275||u(32)!==0x1907||!w||!h||w>8192||h>8192||u(44)||u(48)||u(52)!==1||levels!==Math.floor(Math.log2(Math.max(w,h)))+1)throw Error('Unsupported KTX texture');
 let offset=64+u(60);const mips=[];
 for(let i=0;i<levels;i++){
  const width=Math.max(1,w>>i),height=Math.max(1,h>>i),size=((width+3)>>2)*((height+3)>>2)*8;
  if(offset+4+size>d.byteLength||u(offset)!==size)throw Error('Invalid KTX mip');
  offset+=4;mips.push({data:new Uint8Array(buffer,offset,size),width,height});offset+=size;
 }
 if(offset!==d.byteLength)throw Error('Unexpected KTX bytes');
 const t=new T.CompressedTexture(mips,w,h,T.RGB_ETC2_Format,T.UnsignedByteType);
 t.colorSpace=T.SRGBColorSpace;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=false;t.flipY=false;t.needsUpdate=true;
 return t;
}
export function textureMemoryEstimate(t){
 if(t.isCompressedTexture)return t.mipmaps.reduce((n,m)=>n+m.data.byteLength,0);
 const {width:w=0,height:h=0}=t.image??{};let bytes=0;
 for(let a=w,b=h;a&&b;){bytes+=a*b*4*(t.image?.depth??1);if(!t.generateMipmaps||a===1&&b===1)break;a=Math.max(1,a>>1);b=Math.max(1,b>>1);}
 return bytes;
}
