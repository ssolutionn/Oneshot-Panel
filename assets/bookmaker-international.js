// Read-only public CS2 feeds. The client supplies only a catalogue id.
// Never follow an outbound/affiliate link embedded in a comparison page.
import { isCyberClash, sameTeam } from '../bookmakers.js';

function requireFormat(valid) {
  if (!valid) throw Error('формат линии изменился');
}
const cs = name => /counter[- ]?strike|cs\s*2/i.test(name || '');
const price = value => Number(value) > 1 && Number(value) < 100000 ? Math.round(Number(value)*100)/100 : null;
const decimal = n => Math.abs(n) >= 100 ? price(1 + (n < 0 ? -100/n : n/100)) : null;
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const validName = n => typeof n === 'string' && n.trim() && n.length <= 200;

export function pinnacle(matches, prices) {
  requireFormat(Array.isArray(matches) && Array.isArray(prices));
  const markets = new Map();
  for (const m of prices) {
    requireFormat(m?.matchupId && Array.isArray(m.prices));
    if (m.period !== 0 || m.isAlternate || m.status !== 'open') continue;
    if (!markets.has(m.matchupId)) markets.set(m.matchupId,new Map());
    markets.get(m.matchupId).set(m.type,m.prices);
  }
  const events = [];
  for (const m of matches) {
    requireFormat(validName(m?.league?.name) && m.type);
    const tournament = m.league.name;
    if (m.type !== 'matchup' || m.parentId || !isCyberClash(tournament) || !cs(tournament) ||
        !m.hasMarkets || /^(ended|closed|cancelled|settled|final)$/.test(m.status)) continue;
    const team = side => m.participants.find(p => p.alignment === side)?.name;
    const team1 = team('home'), team2 = team('away'), start = Date.parse(m.startTime);
    requireFormat(validName(team1) && validName(team2) && start && Number.isSafeInteger(m.id));
    const pick = (kind,side) => markets.get(m.id)?.get(kind)?.find(p => p.designation === side);
    const pair = (key,a='home',b='away') => [a,b].map(side => decimal(pick(key,side)?.price));
    const extra = [];
    for (const [kind,key,side,name] of [['handicap','spread','home','Фора'],['total','total','over','Тотал']]) {
      const points = pick(key,side)?.points;
      const odds = kind === 'total' ? pair(key,'over','under') : pair(key);
      if (Number.isFinite(points) && odds.every(Boolean)) extra.push({kind,name,line:String(points),odds});
    }
    events.push({id:String(m.id),team1,team2,tournament,start,live:m.isLive === true,liveOffered:m.hasLive === true,
      odds:pair('moneyline'),markets:extra,size:m.totalMarketCount ? {count:m.totalMarketCount,unit:'рынков'} : null,
      url:'https://www.pinnacle.com/en/esports/'+slug(tournament)+'/'+slug(team1)+'-vs-'+slug(team2)+'/'+m.id+'/'});
  }
  return events;
}

export function bovada(groups) {
  requireFormat(Array.isArray(groups));
  const events = [];
  for (const group of groups) {
    requireFormat(Array.isArray(group?.path) && group.path.length && Array.isArray(group.events));
    const tournament = group.path.find(p => isCyberClash(p.description))?.description;
    if (!tournament || !group.path.some(p => cs(p.description) || cs(p.link))) continue;
    for (const e of group.events) {
      if (e.type !== 'GAMEEVENT' || e.status !== 'O') continue;
      const teams = [true,false].map(home => e.competitors.find(t => t.home === home));
      requireFormat(teams.every(t => validName(t?.name)) && e.id && Number.isFinite(e.startTime) &&
        /^\/esports\/[a-z0-9/-]+$/i.test(e.link));
      const money = e.displayGroups.flatMap(g => g.markets).find(m => m.status === 'O' && m.period?.main &&
        m.description === 'Moneyline' && m.outcomes?.length === 2);
      const odds = teams.map(t => price(money?.outcomes.find(o => o.competitorId === t.id && o.status === 'O')?.price?.decimal));
      events.push({id:String(e.id),team1:teams[0].name,team2:teams[1].name,start:e.startTime,tournament,
        odds,live:e.live === true,url:'https://www.bovada.lv/sports'+e.link});
    }
  }
  return events;
}

// JSON strings in streamed Next.js pages can cross script boundaries.
// Decode only data, without evaluating page scripts or resolving references.
function nextData(html, key, matches) {
  const data = html.split('self.__next_f.push([1,').slice(1).map(part => {
    const end = part.indexOf('])</script>');
    requireFormat(end > 0);
    const chunk = JSON.parse(part.slice(0,end));
    requireFormat(typeof chunk === 'string');
    return chunk;
  }).join('');
  const marker = '"' + key + '":{';
  let index = -1;
  while ((index = data.indexOf(marker,index+1)) !== -1) {
    const start = index + marker.length - 1;
    let depth = 0, quoted = false;
    for (let i=start; i<data.length; i++) {
      const ch = data[i];
      if (quoted && ch === '\\') { i++; continue; }
      if (ch === '"') quoted = !quoted;
      if (quoted) continue;
      if (ch === '{') depth++;
      if (ch === '}' && --depth === 0) {
        const obj = JSON.parse(data.slice(start,i+1));
        if (matches(obj)) return obj;
        index = i;
        break;
      }
    }
    requireFormat(depth === 0);
  }
  throw Error('формат линии изменился');
}
const safeSlug = s => typeof s === 'string' && /^[a-z0-9_-]{1,180}$/i.test(s);
export function egList(html) {
  const lists = nextData(html,'lists',v => Array.isArray(v.live) && Array.isArray(v.upcoming));
  const events = [];
  for (const m of [...lists.live,...lists.upcoming]) {
    requireFormat(m?.game_slug === 'counterstrike' && validName(m.tournament?.title));
    if (!isCyberClash(m.tournament.title)) continue;
    const team1 = m.home_team?.name, team2 = m.away_team?.name;
    requireFormat(validName(team1) && validName(team2) && safeSlug(m._id) && safeSlug(m.tournament._id) && safeSlug(m.slug));
    events.push({id:m._id,team1,team2,start:Date.parse(m.start_date) || null,tournament:m.tournament.title,
      live:lists.live.includes(m),url:'https://egamersworld.com/counterstrike/match/'+m.tournament._id+'/'+m.slug});
  }
  return events;
}
export function egQuotes(html, event) {
  const match = nextData(html,'match',m => m._id === event.id && Array.isArray(m.odds));
  requireFormat(match.home_team?.name === event.team1 && match.away_team?.name === event.team2);
  const rows = event.live ? match.live_odds : match.odds;
  requireFormat(Array.isArray(rows));
  const quotes = [];
  for (const row of rows) {
    const name = row.bookmaker_info?.name, k = row.koef;
    if (!validName(name) || row.bookmaker_info.disabled || !k || k.kx) continue;
    const odds = [price(k.k1),price(k.k2)];
    if (!odds.every(Boolean)) continue;
    if (sameTeam(row.team_1,event.team2) && sameTeam(row.team_2,event.team1)) odds.reverse();
    else if (!sameTeam(row.team_1,event.team1) || !sameTeam(row.team_2,event.team2)) continue;
    quotes.push({name,odds,at:Date.parse(k.date) || null});
  }
  if (rows.length && !quotes.length) throw Error('формат линии изменился');
  return quotes;
}

const plain = s => s.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim();
export function hltvList(html) {
  const blocks = html.split('data-match-wrapper=""').slice(1);
  requireFormat(blocks.length);
  const events = [];
  for (const part of blocks) {
    const tournament = plain(part.match(/data-event-headline="([^"]+)"/)?.[1] || '');
    if (!isCyberClash(tournament)) continue;
    const id = part.match(/^\s*data-match-id="(\d+)"/)?.[1];
    const link = part.match(/href="(\/matches\/(\d+)\/[a-z0-9-]+)"/i);
    const teams = [...part.matchAll(/class="match-teamname[^"]*">([^<]+)</g)].slice(0,2).map(m => plain(m[1]));
    if (teams.length !== 2) continue; // placeholders without opponents
    requireFormat(id && link?.[2] === id);
    events.push({id,team1:teams[0],team2:teams[1],tournament,live:/\blive="true"/.test(part.split('>')[0]),
      start:Number(part.match(/class="match-time"[^>]*data-unix="(\d+)"/)?.[1]) || null,url:'https://www.hltv.org'+link[1]});
  }
  return events;
}
export function hltvQuotes(html, event) {
  requireFormat(html.includes('href="'+event.url+'" rel="canonical"'));
  const quotes = [];
  for (const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    if (!table[1].includes('odds-cell')) continue;
    const teams = [...table[1].matchAll(/class="team-cell">([^<]+)</g)].map(m => plain(m[1]));
    requireFormat(teams[0] === event.team1 && teams[1] === event.team2);
    for (const row of table[1].split(/<tr class="provider[^"]*"/).slice(1)) {
      const name = plain(row.match(/aria-label="Go to ([^"]+)"/)?.[1] || '');
      const odds = [...row.matchAll(/<td class="odds-cell[^"]*">([\s\S]*?)<\/td>/g)].map(m => price(plain(m[1])));
      if (validName(name) && odds.length === 2 && odds.every(Boolean)) quotes.push({name,odds,at:null});
    }
  }
  if (html.includes('odds-cell') && !quotes.length) throw Error('формат линии изменился');
  return quotes;
}

// A fixture alone does not establish that any bookmaker offers a price.
export async function international(book, read) {
  const feed = book.feeds[0], errors = [];
  if (book.kind === 'pinnacle') {
    const [list,markets] = await Promise.all([read(feed.urls[0]),read(feed.prices).then(JSON.parse).catch(() => null)]);
    const matches = JSON.parse(list);
    let events;
    try { events = pinnacle(matches,markets); }
    catch {
      events = pinnacle(matches,[]);
      errors.push('Коэффициенты Pinnacle недоступны');
    }
    return {events,errors};
  }
  const raw = await read(feed.urls[0]);
  if (book.kind === 'bovada') return {events:bovada(JSON.parse(raw)),errors};
  const [list,quotes] = book.kind === 'hltv' ? [hltvList,hltvQuotes] : [egList,egQuotes];
  const matches = list(raw).sort((a,b) => Number(b.live)-Number(a.live) || (a.start || Infinity)-(b.start || Infinity));
  const limit = 5;
  if (matches.length > limit) errors.push('Проверены только ближайшие пять матчей');
  const checks = await Promise.allSettled(matches.slice(0,limit).map(async e => {
    const offers = quotes(await read(e.url),e).slice(0,24);
    return offers.length ? {...e,odds:[null,null],quotes:offers} : null;
  }));
  const failed = checks.filter(c => c.status === 'rejected').length;
  if (failed && failed === checks.length) throw checks[0].reason;
  if (failed) errors.push('Не удалось проверить матчей: ' + failed);
  return {events:checks.filter(c => c.value).map(c => c.value),errors};
}
