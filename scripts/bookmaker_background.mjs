import {readFile,writeFile} from 'node:fs/promises';
import {checkBookmaker} from '../netlify/functions/bookmakers.mjs';
import {snapshot,zenitMenu,backgroundIds} from '../assets/bookmaker-background.js';

const file='work/bookmaker-observations.json';
const rows=JSON.parse(await readFile(file,'utf8'));
await Promise.all(backgroundIds.map(async id=>{
  const index=rows.findIndex(r=>r.id===id);
  // Never feed an earlier snapshot back into the archive as a new observation.
  if (id!=='zenit' && rows[index].ok && !rows[index].background) return;
  const checkedAt=Date.now();
  rows[index]={id,ok:false,checkedAt,events:[]};
  try {
    const result=id==='zenit' ? {id,ok:true,checkedAt,events:zenitMenu(JSON.parse(await readFile('work/zenit.json','utf8')))}
      : (await checkBookmaker(id)).body;
    const clean=snapshot(id,result);
    if (clean) rows[index]=clean;
    console.log('Background',id,!!clean,clean?.events.length,result.errors);
  } catch {console.log('No valid public feed',id);}
}));
await writeFile(file,JSON.stringify(rows));
