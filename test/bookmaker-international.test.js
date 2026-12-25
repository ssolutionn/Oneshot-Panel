import test from 'node:test';
import assert from 'node:assert/strict';
import {BOOKMAKERS, findMatch, parseFeed, sameTeam} from '../bookmakers.js';
import {bovada, egList, hltvList, pinnacle} from '../assets/bookmaker-international.js';
import {emptyDay, mergeDay} from '../assets/bookmaker-history.js';
import {checkBookmaker} from '../netlify/functions/bookmakers.mjs';

const title = 'CIS Esports League CyberClash Season 3', startTime = '2026-12-25T15:00:00Z';
const match = {type:'matchup',league:{name:'CS2 - CyberClash'},id:1642509042,startTime,
  participants:[{name:'Young27',alignment:'away'},{name:'Nemesis',alignment:'home'}],
  hasMarkets:true,hasLive:true,isLive:false,status:'pending'};
const winner = {matchupId:match.id,period:0,type:'moneyline',status:'open',
  prices:[{designation:'away',price:380},{designation:'home',price:-699}]};

test('Pinnacle keeps the match winner, converts American odds and excludes props, maps and other games',()=>{
  const result = pinnacle([match,{...match,parentId:1},{...match,league:{name:'Dota 2 - CyberClash'}},{...match,hasMarkets:false}],
    [winner,{...winner,period:1,prices:[]},{...winner,status:'closed',prices:[]},
      {...winner,type:'spread',prices:[{designation:'home',price:-166,points:-1.5},{designation:'away',price:127,points:1.5}]}]);
  assert.equal(result.length,1);
  assert.equal(result[0].tournament,match.league.name);
  assert.deepEqual(result[0].odds,[1.14,4.8]);
  const flipped = findMatch(result,'Y27','Team Nemesis');
  assert.deepEqual(flipped.odds,[4.8,1.14]);
  assert.equal(flipped.markets[0].line,'+1.5');
  assert.equal(flipped.live,false);
  assert.equal(flipped.liveOffered,true);
  assert.ok(sameTeam('WW','Team WW') && !sameTeam('WW','WWW'));
});

test('Pinnacle price failure preserves match presence, not a fabricated price',async()=>{
  const {body} = await checkBookmaker('pinnacle',async url => url.endsWith('matchups') ?
    Response.json([match]) : new Response(null,{status:403}));
  assert.ok(body.ok && body.errors.length);
  assert.deepEqual(body.events[0].odds,[null,null]);
  assert.equal((await checkBookmaker('pinnacle',async()=>Response.json({}))).body.ok,false);
});

test('Bovada accepts an empty index, never uses live map odds as the match price',()=>{
  assert.deepEqual(bovada([]),[]);
  assert.throws(()=>bovada([{}]));
  const e = {id:'42',status:'O',type:'GAMEEVENT',startTime:Date.parse(startTime),live:true,
    link:'/esports/counter-strike-2/cyberclash/ww-luntiki',
    competitors:[{home:true,name:'WW',id:'a'},{home:false,name:'LUNTIKI',id:'b'}],
    displayGroups:[{markets:[{status:'O',period:{main:false},description:'Moneyline',
      outcomes:[{competitorId:'a',status:'O',price:{decimal:'3.20'}},{competitorId:'b',status:'O',price:{decimal:'1.30'}}]}]}]};
  const groups = [{path:[{description:'CyberClash'},{description:'Counter-Strike 2'}],events:[e]}];
  assert.deepEqual(bovada(groups)[0].odds,[null,null]);
  e.displayGroups[0].markets[0].period.main = true;
  assert.deepEqual(bovada(groups)[0].odds,[3.2,1.3]);
});

test('Marathon public HTML supplies the original title and match URL even when prices are not rendered',()=>{
  const html = '<div>CS 2. CyberClash</div><a data-test="event" href="/su/betting/esports/event/counter-strike-2/cyberclash/ww-vs-luntiki">' +
    '<strong class="u-mobile-only">WW</strong><strong class="u-mobile-only">LUNTIKI</strong><time dateTime="'+startTime+'"></time></a>';
  const book = BOOKMAKERS.find(b=>b.id==='marathon');
  const e = parseFeed(book,html,false)[0];
  assert.equal(e.tournament,'CS 2. CyberClash');
  assert.equal(e.start,Date.parse(startTime));
  assert.deepEqual(e.odds,[null,null]);
  assert.ok(e.url.endsWith('/ww-vs-luntiki'));
  assert.throws(()=>parseFeed(book,html.replace('ww-vs-luntiki','../other'),false));
});

const next = obj => '<script>self.__next_f.push([1,' + JSON.stringify(JSON.stringify(obj)) + '])</script>';
const fixture = {_id:'123',slug:'nemesis-vs-young27-123',game_slug:'counterstrike',
  home_team:{name:'Team Nemesis'},away_team:{name:'Young27'},start_date:startTime,tournament:{title,_id:'cc3'}};
const page = next({lists:{live:[],upcoming:[fixture]}});
const entry = {bookmaker_info:{name:'Rainbet',aff_link:'https://example.com/affiliate'},team_1:'Nemesis',team_2:'Y27',
  koef:{k1:1.14,k2:4.96,date:'2026-12-24T22:00:35.305Z'},url:'https://example.com/other'};
test('EGamersWorld follows only a validated CS2 path, preserves provider names and does not count bare fixtures',async()=>{
  const calls = [];
  const read = odds => checkBookmaker('egw',async (url,init)=>{
    assert.equal(init.redirect,'manual');
    calls.push(url);
    return new Response(url.endsWith('matches') ? page : next({match:{...fixture,odds}}));
  });
  const {body} = await read([entry]);
  assert.equal(body.events[0].tournament,title);
  assert.equal(calls[1],'https://egamersworld.com/counterstrike/match/cc3/nemesis-vs-young27-123');
  assert.equal(JSON.stringify(body).includes('example.com'),false);
  const q = findMatch(body.events,'Y27','Nemesis').quotes[0];
  assert.equal(q.name,'Rainbet');
  assert.deepEqual(q.odds,[4.96,1.14]);
  assert.deepEqual((await read([])).body.events,[]);
  assert.throws(()=>egList(page.replace(fixture.slug,'../unsafe')));
  assert.throws(()=>egList('<html>blocked</html>'));
});

test('HLTV requires a matching canonical page and actual quotes, never follows outbound links',async()=>{
  const link='/matches/2401406/ww-vs-luntiki-cyberclash';
  const list='<div data-match-wrapper="" data-match-id="2401406" live="false"><a href="'+link+'">' +
    '<div data-event-headline="'+title+'"></div><div class="match-time" data-unix="1798200000000"></div>' +
    '<div class="match-teamname text-ellipsis">WW</div><div class="match-teamname text-ellipsis">LUNTIKI</div></a></div>';
  const html='<link href="https://www.hltv.org'+link+'" rel="canonical"><table><tr><td class="team-cell">WW</td><td class="team-cell">LUNTIKI</td></tr>' +
    '<tr class="provider"><td><a aria-label="Go to 1x"></a></td><td class="odds-cell border-left"><a href="/out2/private">3.16</a></td><td class="odds-cell">1.33</td></tr></table>';
  const check = detail => checkBookmaker('hltv',async url=>new Response(url.endsWith('matches') ? list : detail));
  const {body} = await check(html);
  assert.equal(body.events.length,1);
  assert.deepEqual(body.events[0].quotes,[{name:'1x',odds:[3.16,1.33],at:null}]);
  assert.equal((await check(html.replace('2401406','11111'))).body.ok,false);
  assert.throws(()=>hltvList(list.replace(link,'//example.com')));
  assert.throws(()=>hltvList('maintenance'));
});

test('archive keeps earlier provider observations when regional lists rotate, drops other external fields',()=>{
  const e = egList(page)[0], day='2026-12-25';
  const observe = (name,at) => ({id:'egw',ok:true,checkedAt:at,events:[{...e,quotes:[{name,odds:[1.3,3],at,token:'secret'}]}]});
  const first = mergeDay(emptyDay(day),observe('Rainbet',100));
  const second = mergeDay(first,observe('Thunderpick',200));
  assert.deepEqual(second.books.egw.events[0].quotes.map(q=>q.name),['Rainbet','Thunderpick']);
  assert.ok(!JSON.stringify(second).includes('secret'));
});

test('Zenit menu needs actual games and old background data cannot become fresh',async()=>{
  const {zenitMenu,snapshot}=await import('../assets/bookmaker-background.js');
  const dict={league:{1:'CS2. CyberClash. Матчи из 3-х карт'},cmd:{2:'WW',3:'LUNTIKI'}};
  const result={dict,games:{}};
  assert.deepEqual(zenitMenu({code:'OK',result}),[]);
  result.games[5]={id:5,lid:1,c1_id:2,c2_id:3,time:1798200000};
  const data={id:'zenit',ok:true,checkedAt:Date.now(),events:zenitMenu({code:'OK',result})};
  assert.equal(snapshot('zenit',data,data.checkedAt+1800001),null);
  const {body}=await checkBookmaker('zenit',async()=>Response.json(data));
  assert.equal(body.events[0].tournament,dict.league[1]);
  assert.deepEqual(body.events[0].odds,[null,null]);
  assert.equal(body.background,true);
});
