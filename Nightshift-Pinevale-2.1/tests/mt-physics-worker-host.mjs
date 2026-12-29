// Node worker_threads adapter for the browser Worker entrypoints. The actual
// physics-worker.js and rural-worker.js run in DIFFERENT threads; only their
// message transport is adapted. Dependencies are the pinned npm packages.
import {parentPort,workerData} from 'node:worker_threads';
globalThis.self=globalThis;
globalThis.onmessage=null;
globalThis.postMessage=(data,transfer=[])=>parentPort.postMessage(data,transfer);
globalThis.close=()=>parentPort.close();
await import(new URL(workerData.entry,import.meta.url));
parentPort.on('message',data=>globalThis.onmessage({data}));
