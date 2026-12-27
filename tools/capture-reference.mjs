import {writeFileSync} from 'node:fs';
import {physicsTrace} from '../tests/reference/physics.mjs';
import {compare} from '../tests/reference/compare.mjs';
const trace=await physicsTrace();
compare(await physicsTrace(),trace);
// Exclusive creation: never silently replace the original baseline.
writeFileSync(new URL('../tests/reference/physics.json',import.meta.url),JSON.stringify(trace,null,2)+'\n',{flag:'wx'});
