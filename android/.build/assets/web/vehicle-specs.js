// Чтобы добавить машину, скопируйте блок с новым ключом и измените file
// (имя FBX без пути). Этот же ключ передаётся физическому воркеру.
// frontShare — доля момента на передней оси (0 для заднего привода).
// gears — передаточные числа по порядку, reverse — модуль задней передачи.
// launchRPM — обороты старта, shiftTime — пауза в секундах, shiftRPM —
// переключение при полном газе, redline — отсечка по оборотам мотора.
// Размеры в метрах, масса в кг, curve — пары [об/мин, Н·м] при полном газе.
// Дорожные версии. Кривые, потери и время переключения приближённые.
// topKmh служит для подбора сопротивления воздуха на сухом асфальте.
export const vehicleSpecs = {
 impala: {
  file:/impala.*\.fbx$/i, label:'1979 Chevrolet Impala 305 V8',
  length:5.387,width:1.930,height:1.422,wheelbase:2.946,radius:.34,mass:1629,
  frontShare:0, gears:[2.52,1.52,1],reverse:1.93,finalDrive:2.73,
  efficiency:.84,launchRPM:1750,shiftTime:.34,shiftRPM:4350,redline:4900,topKmh:168,
  curve:[[800,220],[1750,310],[2400,319],[3200,273],[4000,223],[4900,150]]
 },
 delta: {
  file:/^(delthf|lancia.*delta.*)\.fbx$/i,label:'Lancia Delta HF Integrale 16V',
  length:3.898,width:1.686,height:1.365,wheelbase:2.479,radius:.298,mass:1250,
  // Delta HF integrale 16v, Technical data, gearbox and centre differential.
  frontShare:.47,gears:[3.5,2.176,1.524,1.156,.917],reverse:3.545,finalDrive:56/18,
  efficiency:.84,launchRPM:2750,shiftTime:.24,shiftRPM:6420,redline:6900,topKmh:220,
  curve:[[900,120],[2000,181],[3000,298],[4200,292],[5500,250],[6200,212],[6900,155]]
 },
 quattro: {
  file:/quattro.*\.fbx$/i,label:'Audi Sport quattro',
  length:4.164,width:1.790,height:1.345,wheelbase:2.224,radius:.315,mass:1300,
  // This rally FBX has a roof aerial. Measure the painted shell instead.
  roofMesh:/lod0_body_body_$/i,
  frontShare:.50,gears:[3.5,2.083,1.368,.962,.821],reverse:3.5,finalDrive:3.875,
  efficiency:.84,launchRPM:3150,shiftTime:.21,shiftRPM:7030,redline:7500,topKmh:250,
  curve:[[900,130],[2000,178],[3000,241],[3700,350],[5500,347],[6700,321],[7500,231]]
 }
};
export const profileFor=name=>Object.keys(vehicleSpecs).find(id=>vehicleSpecs[id].file.test(name))??null;

export function engineTorque(spec,rpm){
 const points=spec.curve;
 for(let i=1;i<points.length;i++){
  const [a,min]=points[i-1],[b,max]=points[i];
  if(rpm<=b)return min+(max-min)*Math.max(0,(rpm-a)/(b-a));
 }
 return points.at(-1)[1];
}

export function roadDrag(spec){
 const v=spec.topKmh/3.6,ratio=spec.gears.at(-1)*spec.finalDrive;
 const rpm=v/spec.radius*ratio*30/Math.PI;
 return (engineTorque(spec,rpm)*ratio*spec.efficiency/spec.radius-.015*spec.mass*9.81)/(v*v);
}
