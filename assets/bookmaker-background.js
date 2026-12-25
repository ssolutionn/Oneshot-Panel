import {isCyberClash,BOOKMAKERS} from '../bookmakers.js';
import {publicEvent} from './bookmaker-history.js';

export const backgroundIds = ['zenit','egw','hltv'];

export function zenitMenu(body) {
  const {dict,games} = body?.result || {};
  if (body?.code !== 'OK' || !dict?.league || !dict.cmd || !games || typeof games !== 'object')
    throw Error('Неполное меню Зенита');
  const events = [];
  for (const game of Object.values(games)) {
    const tournament = dict.league[game.lid];
    if (!isCyberClash(tournament) || !/cs\s*2|counter[- ]?strike/i.test(tournament)) continue;
    const team1 = dict.cmd[game.c1_id], team2 = dict.cmd[game.c2_id];
    if (!team1 || !team2 || !game.id || !Number.isFinite(game.time)) throw Error('Неполный матч Зенита');
    events.push({id:String(game.id),team1,team2,tournament,start:game.time*1000,odds:[null,null],live:false});
  }
  return events;
}

// Revalidate both before publication and on read. Never promote an old snapshot.
export function snapshot(id,data,now=Date.now()) {
  const b=BOOKMAKERS.find(book=>book.id===id);
  if (!backgroundIds.includes(id) || data?.id!==id || data.ok!==true ||
      !Number.isFinite(data.checkedAt) || data.checkedAt>now+60000 || now-data.checkedAt>30*60000 ||
      !Array.isArray(data.events) || data.events.length>100) return null;
  const events=data.events.map(e=>publicEvent(id,e));
  if (events.some(e=>!e || (id!=='zenit' && !e.quotes?.length))) return null;
  return {id,name:b.name,page:b.page,ok:true,background:true,checkedAt:data.checkedAt,
    coverage:id==='zenit'?'prematch':'line-and-live',events,
    errors:data.errors?.length?['Часть матчей не проверена']:[]};
}
