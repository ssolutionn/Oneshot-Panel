import test from 'node:test';
import assert from 'node:assert/strict';
import {mapsFromVeto,result} from '../assets/ww/model.js';
import {roomToPanel} from '../veto-watch.js';
import {parseSchedule, MAP_POOL, VETO_RULES} from '../core.js';

test('CC3 schedule uses Moscow time and numeric day',()=>{
  const [match] = parseSchedule([['STAGE','DATE','MSK (UTC+3)','TEAM 1','TEAM 2'],
    ['Upper Semifinal 1','25.12','15:00','WW','LUNTIKI']]);
  assert.equal(match.date,'25.12');
  assert.equal(match.time,'15:00');
});
test('WW stays first when captains are reversed, decider is neutral',()=>{
  const actions = VETO_RULES.BO3.map((type,i)=>({type,team:i%2,map:MAP_POOL[i],side:'CT'}));
  const veto = roomToPanel({f:'BO3',t:['Y27','WW']},{first:0,actions},['WW','Y27']);
  assert.equal(mapsFromVeto({...veto,actions:actions.slice(0,5)}),null);
  assert.deepEqual(mapsFromVeto(veto),[{name:'Cache',pick:1},{name:'Dust2',pick:0},{name:'Nuke',pick:null}]);
});
test('manual scores, pause, corrections and series end',()=>{
  const maps = ['Mirage','Cache','Nuke'].map(name=>({name,pick:null}));
  const win=['13','0'], loss=['5','13'], blank=['',''];
  assert.equal(result(maps,[win,blank,blank],true)[1].live,true);
  assert.ok(!result(maps,[win,blank,blank],false).some(m=>m.live));
  const end=result(maps,[win,win,blank],true);
  assert.ok(!end.some(m=>m.live));
  assert.equal(result(end,[win,loss,blank],true)[2].live,true);
  for(const invalid of [[win,win,loss],[blank,win,blank],[['3','3'],blank,blank],[['','1'],blank,blank]])
    assert.throws(()=>result(maps,invalid,true));
});

import {selectWW} from '../assets/ww/sheet.js';
test('WW reads a multiline Sheets paste without crossing into another veto',()=>{
  const row={1:'1',9:'WW',13:'LUNTIKI',22:'Map Veto'};
  const rows=[row,...['Upper Semifinal 1','WW vs LUNTIKI · BO3','','WW removed Dust2','LUNTIKI removed Nuke','WW pick Inferno (LUNTIKI CT)','LUNTIKI pick Mirage (WW CT)','WW removed Cache','LUNTIKI removed Anubis','Ancient was left over'].map(line=>({22:line}))];
  assert.deepEqual(selectWW(rows).maps.map(m=>[m.name,m.pick]),[['Inferno',0],['Mirage',1],['Ancient',null]]);
  rows.splice(-1,0,{22:'Map Veto'});
  assert.equal(selectWW(rows).scheduled,true);
});
test('WW overlay follows the sheet with WW on either side and no inferred LIVE',()=>{
  const row = {1:'1',9:'LUNTIKI',13:'WW'};
  assert.equal(selectWW([row]).scheduled,true);
  Object.assign(row,{14:'0',15:'13',22:'WW pick Mirage (LUNTIKI CT) LUNTIKI pick Dust2 (WW T) Ancient was left over'});
  const match = selectWW([row]);
  assert.deepEqual(match.series,[1,0]);
  assert.deepEqual(match.maps[0].score,[13,0]);
  assert.equal(match.maps[1].pick,1);
  assert.ok(!match.maps[1].live);
  row[23]='2';
  assert.equal(selectWW([row]).maps[1].live,true);
  Object.assign(row,{16:'8',17:'13'});
  assert.equal(selectWW([row]).done,true);
  assert.deepEqual(selectWW([row,{1:'3',9:'WW',13:'Y27'}]).teams,['WW','Y27']);
});
