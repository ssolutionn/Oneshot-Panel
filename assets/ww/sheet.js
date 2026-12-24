import {CC3,MAP_POOL,decodeGviz} from '../../core.js';

const team = value => CC3.teams.find(t => t.toLowerCase() === String(value).trim().toLowerCase());
const number = value => /^\d{1,3}$/.test(String(value??'').trim()) ? Number(value) : null;
function pair(row,index,reverse) {
  const values = [number(row[index]),number(row[index+1])];
  if (values.includes(null)) return null;
  return reverse ? values.reverse() : values;
}

// Optional W cell accepts the complete copied HLTV veto, including folded newlines.
function vetoMaps(value,teams) {
  const maps = [];
  for (const [,name,map] of String(value).matchAll(/(\S+)\s+pick\s+(\w+)\s*\(/gi)) {
    const pick = teams.indexOf(team(name));
    if (pick === -1) return null;
    maps.push({name:map,pick});
  }
  const decider = String(value).match(/(\w+)\s+was left over/i)?.[1];
  if (maps.length !== 2 || maps[0].pick === maps[1].pick || !decider) return null;
  maps.push({name:decider,pick:null});
  return maps.every(m=>MAP_POOL.includes(m.name)) && new Set(maps.map(m=>m.name)).size===3 ? maps : null;
}

function readMatch(row, index, rows) {
  const sides = [team(row[9]),team(row[13])];
  if (!sides.includes('WW') || !sides.every(Boolean) || sides[0]===sides[1]) return null;
  const reverse = sides[1]==='WW';
  const teams = reverse ? sides.reverse() : sides;
  // A normal multiline paste into Sheets spreads the veto down column W.
  const lines=[row[22]];
  if (/^map veto$/i.test(String(row[22]).trim())) {
    for (const next of rows.slice(index+1,index+16)) {
      const line=String(next[22]??'').trim();
      if (/^map veto\b/i.test(line)) break;
      lines.push(line);
      if (/was left over/i.test(line)) break;
    }
  }
  const veto = vetoMaps(lines.join(' '),teams);
  const maps = veto || [1,2,3].map(n=>({name:'КАРТА '+n,pick:null,unknown:true}));
  const wins = [0,0];
  let played = 0;
  for (let i=0;i<3 && !wins.includes(2);i++) {
    const score = pair(row,14+i*2,reverse);
    if (!score || score[0]===score[1]) break;
    maps[i].score = score;
    wins[score[0]>score[1]?0:1]++;
    played++;
  }
  const series = [number(row[10]),number(row[12])];
  if (reverse) series.reverse();
  const valid = series.every((n,i)=>n!==null && n>=wins[i] && n<=2) && series[0]+series[1]<=3;
  const total = valid ? series : wins;
  const done = total.includes(2);
  const next = total[0]+total[1];
  const active = !done && number(row[23])===next+1;
  if (active) maps[next].live = true;
  const date = /^\d\d\.\d\d$/.test(row[3]) ? row[3] : '';
  const time = /^\d{1,2}:\d\d/.test(row[6]) ? row[6].slice(0,5) : '';
  const started = !!(played || next || active);
  return {teams,maps,series:total,date,time,done,started,scheduled:!started && !veto,
    summaryOnly:next>played && !veto};
}

export function selectWW(rows) {
  const matches = rows.map((r,i)=>/^[1-6]$/.test(r[1]) && readMatch(r,i,rows)).filter(Boolean);
  return matches.find(m=>m.started && !m.done) || matches.find(m=>!m.done) || matches[matches.length-1] || null;
}

export function followSheet(onMatch,onError=()=>{}) {
  async function refresh() {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try {
      const url = new URL('https://docs.google.com/spreadsheets/d/'+CC3.id+'/gviz/tq');
      url.search = new URLSearchParams({gid:CC3.scheduleGid,range:'A6:Y28',headers:'1',tqx:'out:json',_t:String(Math.floor(Date.now()/30000))});
      const res = await fetch(url,{credentials:'omit',cache:'no-store',signal:controller.signal});
      if (!res.ok) throw Error('Sheets');
      const rows = decodeGviz(await res.text());
      if (rows[0]?.[9] !== 'TEAM 1' || rows[0]?.[13] !== 'TEAM 2') throw Error('Columns');
      onMatch(selectWW(rows));
    } catch { onError(); }
    finally { clearTimeout(timeout); setTimeout(refresh,30000); }
  }
  refresh();
}
