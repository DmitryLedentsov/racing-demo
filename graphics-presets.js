export function isMobileDevice({userAgent='',maxTouchPoints=0,coarse=false,mobile=false}={}){
 return mobile===true||/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)||(/Macintosh/i.test(userAgent)&&maxTouchPoints>1)||coarse&&maxTouchPoints>0;
}
export function graphicsPreset(name,mobile){
 const auto={resolutionMode:'fixed',resolutionScale:'1',aaCars:mobile?'fxaa':'msaa4',aaWorld:mobile?'fxaa':'msaa4',anisotropy:mobile?'0':'16',particleQuality:'high',vehicleAOAlgorithm:'gtao',vehicleAOScope:'player',vehicleLighting:'shadows',grassDistance:'175',treeDistance:'250',treeLOD:'65',treeMode:'adaptive',hdrMode:'auto',bloomMode:'auto',precipitationDensity:'1',lensDensity:'2',lensRefraction:true,bodyWeather:true,skyQuality:mobile?'low':'high',skyResolution:'2k'};
 if(mobile&&name==='auto')return {...auto,resolutionScale:'0.85',anisotropy:'2',hdrMode:'off',bloomMode:'off',vehicleAOScope:'off',grassDistance:'75',treeDistance:'145',treeLOD:'20',particleQuality:'medium',precipitationDensity:'.65',lensDensity:'.65',lensRefraction:false};
 if(name==='ultralow')return {...auto,resolutionMode:'fixed',resolutionScale:'0.5',aaCars:'off',aaWorld:'off',anisotropy:'1',particleQuality:'low',vehicleAOScope:'off',vehicleLighting:'original',grassDistance:'0',treeDistance:'100',treeLOD:'10',treeMode:'unlitTrees',hdrMode:'off',bloomMode:'off',precipitationDensity:'.3',lensDensity:'.5',lensRefraction:false,bodyWeather:false,skyQuality:'low',skyResolution:'2k'};
 if(name==='medium')return {...auto,resolutionMode:'fixed',resolutionScale:'0.85',aaCars:'fxaa',aaWorld:'fxaa',anisotropy:'4',particleQuality:'medium',vehicleAOScope:'off',grassDistance:'90',treeDistance:'180',treeLOD:'40',precipitationDensity:'.7',lensDensity:'1',lensRefraction:false,skyQuality:'medium',skyResolution:'2k'};
 if(name==='high')return {...auto,resolutionMode:'fixed',resolutionScale:'1',aaCars:mobile?'fxaa':'msaa4',aaWorld:mobile?'fxaa':'msaa4',anisotropy:'8',particleQuality:'high',skyQuality:'high',skyResolution:mobile?'2k':'4k'};
 if(name==='ultra')return {...auto,resolutionMode:'native',aaCars:'msaa4',aaWorld:'msaa4',anisotropy:'16',particleQuality:'ultra',vehicleAOScope:'all',grassDistance:'250',treeDistance:'500',treeLOD:'150',precipitationDensity:'1.5',lensDensity:'3',skyQuality:'ultra',skyResolution:'4k'};
 return auto;
}
export function supportedAA(request,options){return options.some(o=>o.id===request&&!o.disabled)?request:options.some(o=>o.id==='fxaa'&&!o.disabled)?'fxaa':'off';}
