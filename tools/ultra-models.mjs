// Run after tools/build-vale.mjs. Use full-detail casters only for Ultra.
import {readFileSync,writeFileSync} from 'node:fs';
const m=JSON.parse(readFileSync('assets/forest/models.json'));
const parts=[...m.trees.map(t=>t.levels[0]),...m.rocks];
if(m.rocks.length!==m.rocksMobile.length)throw Error('Rock type count mismatch');
const rows=[];
for(const [id,level] of parts.entries())for(const p of level){
 const alpha=p.material==='pine_foliage'?1:p.material==='fir_foliage'?2:0;
 rows.push([id,p.vOffset,p.vertices,p.iOffset,p.indices,alpha].join(' '));
}
writeFileSync((process.argv[2]??'.vale-build')+'/models-ultra',rows.join('\n'));
