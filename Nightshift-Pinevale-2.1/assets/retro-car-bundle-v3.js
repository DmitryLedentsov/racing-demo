// Keep original FBX and emissive map; replace the reduced color atlas with the source-resolution asset.
import {retroCarFiles as original} from './retro-car-bundle-v2.js';
import {redAtlas} from './retro-car-red-1024.js';
import {blackAtlas} from './retro-car-black-1024.js';
export function colorAtlas(color='red'){return color==='black'?blackAtlas():redAtlas();}
export function retroCarFiles(color='red'){return [...original().filter(f=>/\.fbx$/i.test(f.name)||/emissive/i.test(f.name)),colorAtlas(color)];}
