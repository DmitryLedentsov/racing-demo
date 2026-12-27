// Document import maps do not apply to module workers. Keep the same pinned
// libraries as index.html; Node tests and the document retain bare imports.
const worker=typeof WorkerGlobalScope!=='undefined'&&globalThis instanceof WorkerGlobalScope;
const trace=stage=>{if(worker)console.info(`[physics-debug] ${stage} @ ${performance.now().toFixed(1)} ms`);};
trace('Three.js import begin');
export const T=await (worker?import('https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js'):import('three'));
trace('Three.js import done; Rapier import begin');
export const R=(await (worker?import('https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.18.0/rapier.mjs'):import('rapier'))).default;

trace('Rapier import done');
