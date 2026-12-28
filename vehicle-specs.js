// Чтобы добавить машину, скопируйте блок с новым ключом и измените file
// (имя FBX без пути). Этот же ключ передаётся физическому воркеру.
// frontShare — доля момента на передней оси (0 для заднего привода).
// gears — передаточные числа по порядку, reverse — модуль задней передачи.
// launchRPM — обороты старта, shiftTime — пауза в секундах, shiftRPM —
// переключение при полном газе, redline — отсечка по оборотам мотора.
// Размеры в метрах, масса в кг, curve — пары [об/мин, Н·м] при полном газе.
// Дорожные/раллийные версии. Кривые, потери и время переключения приближённые.
// springScale/damperScale/gripScale/brakeScale — множители базовых настроек.
// cgHeight — оценка высоты центра масс над ровной дорогой (м);
// frontWeight — оценка статической доли веса спереди, НЕ доля привода.
// Это калибровочные оценки, не заводские измерения.
// topKmh служит для подбора сопротивления воздуха на сухом асфальте.
export const vehicleSpecs = {
 impala: {
  file:/impala.*\.fbx$/i, label:'1979 Chevrolet Impala 305 V8',
  length:5.387,width:1.930,height:1.422,wheelbase:2.946,radius:.34,mass:1629,
  cgHeight:.56,frontWeight:.55,
  frontShare:0, gears:[2.52,1.52,1],reverse:1.93,finalDrive:2.73,
  efficiency:.84,launchRPM:1750,shiftTime:.34,shiftRPM:4350,redline:4900,topKmh:168,
  curve:[[800,220],[1750,310],[2400,319],[3200,273],[4000,223],[4900,150]]
 },
 delta: {
  file:/^(delthf|lancia.*delta.*)\.fbx$/i,label:'Lancia Delta HF Integrale 16V',
  length:3.898,width:1.686,height:1.365,wheelbase:2.479,radius:.298,mass:1250,
  // Delta HF integrale 16v, Technical data, gearbox and centre differential.
  cgHeight:.52,frontWeight:.59,
  frontShare:.47,gears:[3.5,2.176,1.524,1.156,.917],reverse:3.545,finalDrive:56/18,
  efficiency:.84,launchRPM:2750,shiftTime:.24,shiftRPM:6420,redline:6900,topKmh:220,
  curve:[[900,120],[2000,181],[3000,298],[4200,292],[5500,250],[6200,212],[6900,155]]
 },
 quattro: {
  file:/quattro.*\.fbx$/i,label:'Audi Sport quattro',
  length:4.164,width:1.790,height:1.345,wheelbase:2.224,radius:.315,mass:1300,
  // This rally FBX has a roof aerial. Measure the painted shell instead.
  roofMesh:/lod0_body_body_$/i,
  cgHeight:.50,frontWeight:.60,
  frontShare:.50,gears:[3.5,2.083,1.368,.962,.821],reverse:3.5,finalDrive:3.875,
  efficiency:.84,launchRPM:3150,shiftTime:.21,shiftRPM:7030,redline:7500,topKmh:250,
  curve:[[900,130],[2000,178],[3000,241],[3700,350],[5500,347],[6700,321],[7500,231]]
 },
 // Model variants of the same car share the same mechanical configuration.
 lada2107: {
  file:/^(2107|lada_2107(?:-1)?)\.fbx$/i,label:'VAZ-2107 1.5',
  length:4.145,width:1.620,height:1.446,wheelbase:2.424,radius:.289,mass:1040,
  cgHeight:.57,frontWeight:.54,
  frontShare:0,gears:[3.667,2.1,1.361,1,.82],reverse:3.53,finalDrive:4.1,
  efficiency:.87,launchRPM:2200,shiftTime:.34,shiftRPM:5100,redline:6000,topKmh:145,
  curve:[[850,52],[1800,81],[3400,106],[4500,101],[5500,87],[6000,68]],
  springScale:.82,damperScale:.80,gripScale:.82,brakeScale:.74
 },
 niva: {
  file:/^model\.fbx$/i,label:'VAZ-21213 Niva 1.7',
  length:3.740,width:1.680,height:1.640,wheelbase:2.200,radius:.350,mass:1210,
  cgHeight:.68,frontWeight:.56,
  frontShare:.50,gears:[3.667,2.1,1.361,1,.82],reverse:3.53,finalDrive:3.9*1.2,
  efficiency:.81,launchRPM:2400,shiftTime:.36,shiftRPM:4700,redline:6000,topKmh:137,
  curve:[[850,63],[1800,99],[3000,119],[4000,127],[5200,107],[6000,79]],
  springScale:.92,damperScale:1.03,gripScale:.85,brakeScale:.80
 },
 nivaClassic: {
  file:/^niva\.fbx$/i,label:'VAZ-2121 Niva 1.6',
  length:3.720,width:1.680,height:1.640,wheelbase:2.200,radius:.350,mass:1150,
  cgHeight:.68,frontWeight:.56,
  frontShare:.50,gears:[3.67,2.1,1.36,1],reverse:3.53,finalDrive:4.3*1.2,
  efficiency:.80,launchRPM:2300,shiftTime:.37,shiftRPM:5100,redline:6000,topKmh:130,
  curve:[[850,58],[1800,91],[3000,110],[4000,116],[5200,100],[6000,75]],
  springScale:.87,damperScale:.92,gripScale:.84,brakeScale:.76
 },
 poloWrc: {
  file:/^final_model_wrc\.fbx$/i,label:'2015 Volkswagen Polo R WRC',
  length:3.976,width:1.820,height:1.356,wheelbase:2.480,radius:.325,mass:1200,
  cgHeight:.46,frontWeight:.57,
  frontShare:.50,gears:[3.10,2.20,1.67,1.31,1.10,.94],reverse:3.0,finalDrive:4.55,
  efficiency:.88,launchRPM:3800,shiftTime:.10,shiftRPM:6900,redline:7500,topKmh:200,
  curve:[[900,120],[2000,212],[3500,390],[5000,430],[6250,358],[6900,320],[7500,225]],
  springScale:1.42,damperScale:1.44,gripScale:1.08,brakeScale:1.30
 },
 evo6: {
  file:/^final_model_r3\.fbx$/i,label:'1999 Mitsubishi Lancer Evolution VI GSR',
  length:4.350,width:1.770,height:1.415,wheelbase:2.510,radius:.318,mass:1360,
  cgHeight:.49,frontWeight:.59,
  frontShare:.50,gears:[2.785,1.95,1.407,1.031,.761],reverse:3.416,finalDrive:4.529,
  efficiency:.85,launchRPM:3200,shiftTime:.22,shiftRPM:6800,redline:7500,topKmh:241,
  curve:[[850,110],[2000,200],[3000,373],[4000,360],[5500,333],[6500,303],[7500,210]],
  springScale:1.22,damperScale:1.22,gripScale:1.04,brakeScale:1.14
 },
 subaruRally: {
  file:/^subaru impreza free\.fbx$/i,label:'Subaru Impreza WRC (rally setup)',
  length:4.340,width:1.770,height:1.390,wheelbase:2.520,radius:.320,mass:1230,
  cgHeight:.46,frontWeight:.56,
  frontShare:.48,gears:[3.10,2.14,1.65,1.30,1.08,.90],reverse:3.40,finalDrive:4.45,
  efficiency:.86,launchRPM:3500,shiftTime:.13,shiftRPM:6800,redline:7500,topKmh:205,
  curve:[[900,120],[2200,220],[3500,425],[4000,471],[5000,420],[6000,350],[7000,285],[7500,210]],
  springScale:1.35,damperScale:1.38,gripScale:1.08,brakeScale:1.25
 },
 subaruSti: {
  file:/^siwrx2004 mrt\.fbx$/i,label:'2004 Subaru Impreza WRX STI (custom)',
  length:4.415,width:1.740,height:1.440,wheelbase:2.525,radius:.317,mass:1470,
  cgHeight:.49,frontWeight:.59,
  frontShare:.35,gears:[3.636,2.375,1.761,1.346,1.062,.842],reverse:3.545,finalDrive:3.90,
  efficiency:.85,launchRPM:3300,shiftTime:.22,shiftRPM:6800,redline:7500,topKmh:245,
  curve:[[900,105],[2000,185],[3000,300],[4000,343],[5000,330],[6000,315],[6800,265],[7500,190]],
  springScale:1.25,damperScale:1.24,gripScale:1.05,brakeScale:1.18
 },
 // Unspecified versions: estimated setup from visual class and proportions.
 toyama: {
  file:/^toyama\.fbx$/i,label:'Toyama XR (AWD sport sedan)',
  length:4.45,width:1.86,height:1.45,wheelbase:2.58,radius:.325,mass:1430,
  cgHeight:.51,frontWeight:.58,
  frontShare:.45,gears:[3.50,2.17,1.52,1.15,.88,.72],reverse:3.4,finalDrive:4.35,
  efficiency:.85,launchRPM:3000,shiftTime:.24,shiftRPM:6300,redline:7200,topKmh:235,
  curve:[[900,100],[2000,165],[3000,280],[4000,320],[5000,307],[6200,274],[7200,205]],
  springScale:1.13,damperScale:1.12,gripScale:1.01,brakeScale:1.05
 },
 supercarGT: {
  file:/^gt\.fbx$/i,label:'Supercar GT (Ford GT-style)',
  length:4.643,width:1.953,height:1.125,wheelbase:2.710,radius:.345,mass:1538,
  cgHeight:.43,frontWeight:.43,
  frontShare:0,gears:[2.61,1.71,1.23,.94,.77,.63],reverse:3.135,finalDrive:3.36,
  efficiency:.88,launchRPM:3300,shiftTime:.22,shiftRPM:6350,redline:7000,topKmh:330,
  curve:[[900,210],[2000,460],[3750,678],[5000,650],[6500,602],[7000,470]],
  springScale:1.60,damperScale:1.54,gripScale:1.12,brakeScale:1.38
 },
 retro: {
  file:/^car\.fbx$/i,label:'Retro Car (fictional compact)',
  length:4.20,width:1.52,height:1.32,wheelbase:2.135,radius:.256,mass:960,
  cgHeight:.55,frontWeight:.53,
  frontShare:0,gears:[3.60,2.05,1.36,1],reverse:3.4,finalDrive:3.9,
  efficiency:.86,launchRPM:2000,shiftTime:.34,shiftRPM:4900,redline:6500,topKmh:148,
  curve:[[850,51],[2000,89],[3400,110],[4500,106],[5400,92],[6200,65]],
  springScale:.83,damperScale:.80,gripScale:.83,brakeScale:.73
 }
};
export function profileFor(name,files=[]){
 const base=name.split(/[\\/]/).at(-1);
 const id=Object.keys(vehicleSpecs).find(id=>vehicleSpecs[id].file.test(base))??null;
 // "model.fbx" and "Car.fbx" are too generic to identify arbitrary imports.
 if(id==='niva'&&!/(^|[\\/])lada-niva(?:_\d+[KК])?[\\/]model\.fbx$/i.test(name)&&!(Array.isArray(files)&&files.some(f=>/^niva_bodyshell_albedo\./i.test(f.name))))return null;
 if(id==='retro'&&!Array.isArray(files))return null;
 if(id==='retro'&&!files.some(f=>/^car-(red|black|emissive)\./i.test(f.name)))return null;
 return id;
}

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
