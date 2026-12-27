import {attribute,uv,texture,textureMatrix,vec3,vec4,mix,sin,If,Fn} from 'three/tsl';
import {RetroLambertNodeMaterial} from './retro-node-materials.js?v=wg1';

// Match the original map_fragment, including explicit gradients outside
// the non-uniform branches and the shared meadow texture UV transform.
export function terrainNodeMaterial(tex){
 const m=new RetroLambertNodeMaterial({color:0xffffff,map:tex.ShortForestGrass});
 const meadowMap=texture(tex.ShortForestGrass);
 m.colorNode=Fn(()=>{
  const blend=attribute('surfaceBlend','vec3');
  const p=textureMatrix(meadowMap).mul(vec3(uv(),1)).xy.toVar();
  const dx=p.dFdx().toVar(),dy=p.dFdy().toVar();
  const ground=vec4(0).toVar(),road=vec4(0).toVar();
  const sample=(map,scale)=>texture(map,p.mul(scale)).grad(dx.mul(scale),dy.mul(scale));
  If(blend.r.lessThan(1),()=>{
   If(blend.b.lessThan(1),()=>{ground.assign(sample(tex.ShortForestGrass,1));});
   If(blend.b.greaterThan(0),()=>{
    const wild=sample(tex.WildForestGrass,.79),soil=sample(tex.WildGround,.87);
    ground.assign(mix(ground,mix(wild,soil,.42),blend.b));
   });
   const macro=sin(p.x.mul(.38).add(p.y.mul(.21))).mul(sin(p.y.mul(.29).sub(p.x.mul(.18)))).mul(.14).add(.86);
   ground.rgb.mulAssign(vec3(.88,.81,.65).mul(macro));
  });
  If(blend.r.greaterThan(0),()=>{
   const dirt=sample(tex.DryGround,1.12),gravel=sample(tex.Gravel,1.25);
   road.assign(mix(dirt,gravel,blend.g.mul(.65)));
   road.rgb.mulAssign(vec3(.96,.88,.76));
  });
  return mix(ground,road,blend.r);
 })();
 return m;
}
