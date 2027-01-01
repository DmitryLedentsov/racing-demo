import {uniform,uniformTexture,atan,asin,clamp,vec2,reference,positionWorld,cameraPosition,smoothstep,attribute,uv,texture,textureMatrix,vec3,vec4,mix,sin,If,Fn} from 'three/tsl';
import {RetroLambertNodeMaterial} from './retro-node-materials.js?v=wg1';

// Match the original map_fragment, including explicit gradients outside
// the non-uniform branches and the shared meadow texture UV transform.
export function terrainNodeMaterial(tex,weather){
 const m=new RetroLambertNodeMaterial({color:0xffffff,map:tex.ShortForestGrass});
 const meadowMap=texture(tex.ShortForestGrass),skyMap=uniformTexture(tex.ShortForestGrass),skyEnabled=uniform(false);
 m.userData.setSkyReflection=map=>{skyMap.value=map??tex.ShortForestGrass;skyEnabled.value=!!map;};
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
  const result=mix(ground,road,blend.r).toVar();
  const cover=reference('cover','float',weather);
  If(cover.lessThan(0),()=>{
   const snow=vec3(.75,.83,.94).mul(result.g.mul(.45).add(.71).sub(blend.r.mul(.13)));
   result.rgb.assign(mix(result.rgb,snow,cover.negate().sqrt().mul(.94)));
  }).ElseIf(cover.greaterThan(0),()=>{
   const {x,z}=positionWorld;
   const basin=sin(x.mul(.91).add(z.mul(.38))).add(sin(z.mul(.61).sub(x.mul(.47)))).add(sin(x.mul(2.07).sub(z.mul(.82))).mul(.38));
   const pool=smoothstep(0,.22,basin.sub(1.82).add(cover.mul(.93))).mul(blend.r);
   const grazing=cameraPosition.sub(positionWorld).normalize().y.abs().oneMinus();
   const ripple=sin(z.mul(47).add(sin(x.mul(7))).add(sin(z.mul(8)).mul(.6))).mul(.09).add(.91);
   const sky=vec3(.027,.031,.047).add(vec3(.25,.18,.23).mul(grazing.pow(4))).mul(ripple).toVar();
   If(skyEnabled.and(pool.greaterThan(.001)),()=>{
    const ray=positionWorld.sub(cameraPosition).normalize().reflect(vec3(0,1,0));
    const skyUV=vec2(atan(ray.z,ray.x).div(2*Math.PI).add(.5),asin(clamp(ray.y,-1,1)).div(Math.PI).add(.5));
    sky.assign(skyMap.sample(skyUV).level(0).rgb.mul(ripple).mul(grazing.pow(4).mul(.65).add(.15)));
   });
   result.rgb.assign(mix(result.rgb.mul(cover.mul(.33).oneMinus()),sky,pool.mul(.74)));
  });
  return result;
 })();
 return m;
}
