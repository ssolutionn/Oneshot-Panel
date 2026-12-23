import {CC3, decodeGviz, parseSchedule} from '../../core.js';
import {roomToPanel} from '../../veto-watch.js';
import {displayRelayIdentity} from '../../veto-room.js';
import {bridgeSecrets, newBridgeCode, seal} from '../../vdo.js';
import {RelayClient} from '../veto-relay-client.js';
import {mapsFromVeto, result} from './model.js';

const $ = id => document.getElementById(id);
const STORE = 'oneshot-ww-v1';
const opponents = CC3.teams.slice(1);

async function schedule() {
  const select = $('wwMatch');
  const saved = select.value;
  const options = opponents.map(name => new Option('WW — ' + name, name));
  try {
    const url = new URL('https://docs.google.com/spreadsheets/d/' + CC3.id + '/gviz/tq');
    url.search = new URLSearchParams({gid:CC3.scheduleGid,range:'A6:N22',headers:'1',tqx:'out:json'});
    const response = await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
    const matches = parseSchedule(decodeGviz(await response.text()));
    const ww = matches.filter(m => [m.team1,m.team2].includes('WW'));
    for (const m of ww.reverse()) {
      const opponent = m.team1 === 'WW' ? m.team2 : m.team1;
      if (opponents.includes(opponent)) options.unshift(new Option(
        m.date+' '+m.time+' МСК · '+m.stage+' · WW — '+opponent, opponent+'|'+m.key));
    }
    $('wwSchedule').textContent = 'Расписание из Google Sheets · счёт вводится вручную.';
  } catch {
    $('wwSchedule').textContent = 'Расписание недоступно. Выбери соперника вручную.';
  }
  select.replaceChildren(...options);
  if (options.some(o => o.value === saved)) select.value = saved;
}

export async function startWW(panel, currentRoom) {
  for (const name of opponents) $('wwMatch').add(new Option('WW — '+name,name));
  schedule();
  setInterval(schedule, 120000);
  let state = JSON.parse(localStorage.getItem(STORE)) || {
    secret:newBridgeCode()+newBridgeCode(), view:newBridgeCode(), match:null
  };
  localStorage.setItem(STORE, JSON.stringify(state));
  const publisher = await displayRelayIdentity(state.secret,'dock');
  const {key} = await bridgeSecrets(state.view);
  const url = new URL('/assets/ww/index.html', location.origin);
  url.hash = new URLSearchParams({channel:publisher.topic,view:state.view});
  const status = message => { $('wwStatus').textContent = message; };
  let client, revision = 0, retry;
  async function publish() {
    clearTimeout(retry);
    const id = ++revision;
    const box = await seal(key,{type:'ww-bo3',match:state.match});
    if (id !== revision) return;
    client ||= new RelayClient('/api/veto-relay',[publisher.topic],()=>{}, {publisher,interval:60000});
    const sent = await client.send(box);
    if (id !== revision) return;
    status(sent ? 'Сервер принял обновление.' : 'Нет связи с сервером. Сохранено локально, повтор через 5 секунд.');
    if (!sent) retry = setTimeout(publish,5000);
  }
  function draw() {
    const match = state.match;
    $('wwTitle').textContent = match ? state.label : state.room ? state.label+' · ждём окончания вето' : 'Заставка';
    $('wwForm').hidden = !match;
    $('wwMaps').replaceChildren();
    if (!match) return;
    $('wwLive').checked = match.maps.some(m => m.live);
    match.maps.forEach((map,i) => {
      const row = document.createElement('div');
      row.className = 'ww-row';
      const title = document.createElement('b');
      title.textContent = map.name+' · '+(map.pick === null ? 'решающая' : 'пик '+match.teams[map.pick]);
      row.append(title);
      match.teams.forEach((team,j) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.inputMode = 'numeric';
        input.maxLength = 3;
        input.value = map.score?.[j] ?? '';
        input.name = 'map'+i+'team'+j;
        label.append(team+' ',input);
        row.append(label);
      });
      $('wwMaps').append(row);
    });
  }
  function save(next) {
    localStorage.setItem(STORE, JSON.stringify(next));
    state = next;
    draw();
    publish();
  }
  function follow() {
    const live = currentRoom();
    if (!state.room || state.match || live?.room.r !== state.room) return;
    const maps = mapsFromVeto(roomToPanel(live.room,live.state,state.teams));
    if (maps) save({...state,match:{teams:state.teams,maps}});
  }
  $('wwBind').onclick = () => {
    const live = currentRoom();
    const select = $('wwMatch');
    const opponent = select.value.split('|')[0];
    const teams = ['WW',opponent];
    if (!live || live.room.f !== 'BO3' || !teams.every(t => live.room.t.some(n => n.trim().toLowerCase() === t.toLowerCase())))
      return status('Открой комнату BO3 для WW и '+opponent+' в блоке вето капитанов.');
    if (state.room && !confirm('Заменить привязку и сбросить результаты WW?')) return;
    const maps = mapsFromVeto(roomToPanel(live.room,live.state,teams));
    save({...state,room:live.room.r,teams,label:select.selectedOptions[0].textContent,match:maps ? {teams,maps} : null});
  };
  $('wwReset').onclick = () => {
    if (confirm('Отвязать комнату, удалить результаты WW и вернуть заставку?'))
      save({secret:state.secret,view:state.view,match:null});
  };
  $('wwForm').onsubmit = event => {
    event.preventDefault();
    try {
      const scores = [...$('wwMaps').children].map(row => [...row.querySelectorAll('input')].map(i => i.value.trim()));
      const maps = result(state.match.maps,scores,$('wwLive').checked);
      save({...state,match:{...state.match,maps}});
    } catch (error) { status(error.message); }
  };
  const short = new URL('/ww',location.origin);
  $('wwAddress').textContent = short.href;
  $('wwPreview').href = short.href;
  $('wwSetup').onclick = () => { $('obsNavBtn').click(); $('wwObs').scrollIntoView(); };
  import('./sheet.js').then(({followSheet})=>followSheet(match=>{
    $('wwSheetStatus').textContent = match ? match.teams.join(' — ')+' · '+match.date+' '+match.time+' МСК · '+match.series.join(' : ') : 'Ожидаем матч WW';
  },()=>{ $('wwSheetStatus').textContent='Таблица недоступна. Повтор через 30 секунд.'; }));
  $('wwDirect').onclick = () => { panel.copy(url.href); publish(); };
  for (const button of [$('wwCopy'),$('wwObsCopy')]) {
    button.disabled = false;
    button.onclick = () => panel.copy(short.href);
  }
  window.addEventListener('storage', event => {
    if (event.key !== STORE || !event.newValue) return;
    state = JSON.parse(event.newValue);
    clearTimeout(retry);
    draw();
  });
  draw();
  if (state.room) publish();
  setInterval(follow,1000);
}
