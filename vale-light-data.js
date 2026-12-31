const layers=82;
// One bit per 4.6875 cm visibility sample on disk. Resolve the clear sky
// coverage once. The lower tier integrates every 2x2 group before filtering.
export function resolveLight(bits,indirect,high){
 const scale=high?1:2,w=1024/scale,h=w*2,N=w*h*layers;
 if(bits.length!==1024*2048*layers/8||indirect.length!==128*256*layers*2)throw Error('Incorrect Vale light archive');
 const sun=new Uint8Array(N),ao=new Uint8Array(N/32);
 if(high){
  for(let i=0,k=0;i<bits.length;i++){
   const v=bits[i];for(let b=0;b<8;b++)sun[k++]=((v>>b)&1)*255;
  }
  ao.set(indirect);
 }else{
  const sum=[0,1,1,2];
  for(let j=0,k=0;j<h*layers;j++)for(let i=0;i<128;i++){
   const a=j*256+i;
   for(let b=0;b<8;b+=2)sun[k++]=Math.round(63.75*(sum[(bits[a]>>b)&3]+sum[(bits[a+128]>>b)&3]));
  }
  for(let j=0,k=0;j<layers*128;j++)for(let i=0;i<64;i++)for(let c=0;c<2;c++){
   const a=j*512+4*i+c;
   ao[k++]=(indirect[a]+indirect[a+2]+indirect[a+256]+indirect[a+258]+2)>>2;
  }
 }
 // Fixed world-space tent kernel. Adjacent rows include the next sector.
 const row=new Uint8Array(w);
 for(let y=0;y<N;y+=w){
  for(let x=1;x<w-1;x++){const i=y+x;row[x]=(sun[i-1]+sun[i]*2+sun[i+1]+2)>>2;}
  sun.set(row,y);
 }
 const prev=sun.slice(0,w);
 for(let y=0;y<N-w;y+=w)for(let x=0;x<w;x++){
  const i=y+x,v=sun[i];sun[i]=(prev[x]+v*2+sun[i+w]+2)>>2;prev[x]=v;
 }
 return {sun,ao,w,h};
}
