const CC3_ID = '10_mWKlEkYFhzUq8yFIQlVKV0ZNGeF-FlhTLIPPvmzjY';
export const CC3 = {
  name: 'CyberClash Season 3', game: 'cs2', slug: 'cc3', blocks: true, id: CC3_ID,
  gid: '2028876249', scheduleGid: '1212769715',
  teams: ['WW', 'LUNTIKI', 'Nemesis', 'Y27']
};
export const DEFAULT_SOURCE = {
  id: '1e__ijBjufD19SWBkSJL177vmmfMh2tdykYQHAS06S8I',
  gid: '1315978454',
  // Schedule (Group Stage) of the organizer's sheet: every day, by date.
  scheduleId: '1GtwcpVnyxY1YOs6ZTrXwJr5mjZqI0QxjLSKjimn9G2o',
  scheduleGid: '815739139',
  // Schedule (Playoffs), read together with the group stage (from 29.10).
  playoffsGid: '1212769715'
};

const SEASON3_SHEET_ID = '1hglUuahUqEEcTZjiok63ZcGDQByJiV4Ic5Vh_R-A82A';
export const WOMENS_CS2_NAME = 'Women’s CyberClash Season 1';
export const SEASON3_SOURCE = {
  id: SEASON3_SHEET_ID,
  gid: '1118827901',
  scheduleId: SEASON3_SHEET_ID,
  scheduleGid: '1325268422',
  playoffsGid: '1361112809'
};

const MLBB_SHEET_ID = '1wOd-hUf-CkGYEOmiGcxLoANOg6qTmXLNowYDMBg0L5o';
export const MLBB_SOURCE = {
  id: MLBB_SHEET_ID, gid: '910001', scheduleId: MLBB_SHEET_ID,
  scheduleGid: '910004', playoffsGid: '910006'
};

export function scheduleRange(id, gid) {
  return id === SEASON3_SOURCE.scheduleId &&
    [SEASON3_SOURCE.scheduleGid, SEASON3_SOURCE.playoffsGid].includes(gid) ? 'A6:N300' : 'A1:N300';
}

const line = value => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();

export function decodeGviz(text) {
  const begin = text.indexOf('{'), end = text.lastIndexOf('}');
  let result;
  try { result = JSON.parse(text.slice(begin, end + 1)); }
  catch {
    throw new Error('Не удалось прочитать ответ Google Sheets. Проверь доступ на просмотр по ссылке.');
  }
  if (result.status !== 'ok' || !Array.isArray(result.table?.rows)) {
    throw new Error('Google Sheets не разрешил чтение. Нужен доступ на просмотр по ссылке.');
  }
  // With headers=1 the header row comes back as column labels, so text
  // headers above time or number columns are not dropped as minority type.
  const labels = (result.table.cols || []).map(c => line(c?.label));
  const rows = result.table.rows.map(row => (row.c || []).map(c => line(c?.f ?? c?.v)));
  return labels.some(Boolean) ? [labels, ...rows] : rows;
}

// VDO.Ninja keeps only letters, digits and _ in a stream ID: everything
// else becomes "_" ("Q-Q" publishes as "Q_Q"). Links and the webcam status
// use the ID VDO.Ninja will really have.
export function vdoId(value) {
  return line(value).replace(/[\W]+/g, '_').slice(0, 64);
}

export function vdoPushId(value) {
  const text = line(value);
  let raw;
  try {
    const url = new URL(text);
    raw = url.searchParams.get('push') || url.searchParams.get('id') || '';
  } catch {
    // A bare PUSH ID is also accepted; query strings without a full URL are not.
    if (!/^[^?&#\s]+$/.test(text)) return '';
    raw = text;
  }
  try { return vdoId(decodeURIComponent(raw)); } catch { return ''; }
}

// A bad row (no room, a repeated ID) is skipped and reported in
// teams.skipped: one pasted stand-in must not take every roster down.
export function parseTeams(rows, { requireRoom = true } = {}) {
  const teams = [], byName = new Map(), ids = new Set(), skipped = [];
  rows.forEach((row, index) => {
    const v = row.map(line);
    if (!v[0] || !v[1] || !v[3] ||
        !['Основной', 'Запасной', 'Тренер'].includes(v[8])) return;
    // L: the team's VDO.Ninja room password (sheet «Комнаты», column «Пароль»).
    const name = v[1], nick = v[3], id = vdoId(v[4] || nick), room = v[5], password = v[11] || '';
    if (requireRoom && !room) { skipped.push(`строка ${index + 1}: у ${nick} (${name}) не указана комната`); return; }
    if (ids.has(v[0])) { skipped.push(`строка ${index + 1}: повтор ID ${v[0]}`); return; }
    ids.add(v[0]);
    if (!byName.has(name)) {
      const team = { name, room, password, players: [], sourceRow: index + 1 };
      teams.push(team);
      byName.set(name, team);
    }
    byName.get(name).players.push({
      key: v[0], slot: v[2], nick, id, room, password,
      role: v[8], sourceRow: index + 1
    });
  });
  teams.skipped = skipped;
  if (!teams.length) {
    throw new Error('На листе не найден состав. Нужен лист «Все игроки»: ID, команда, слот, ник, ID потока, room, PUSH, VIEW, роль.');
  }
  return teams;
}

// The women's tournament sheet has two team blocks per row. Room credentials are assigned locally.
export function parseSeason3Roster(rows, { mlbb = false } = {}) {
  const heading = /^TEAM \d+$/i;
  const columns = new Set();
  for (const row of rows) {
    row.forEach((value, index) => {
      if (heading.test(line(value))) columns.add(index);
    });
  }
  const teams = [];
  for (const column of [...columns].sort((a, b) => a - b)) {
    let team;
    for (const row of rows) {
      const role = line(row[column]);
      if (heading.test(role)) {
        const name = line(row[column + 2]);
        team = name ? { name, players: [], ...(mlbb ? { mlbbTeamId: role.toUpperCase() } : {}) } : null;
        if (team) teams.push(team);
        continue;
      }
      const nick = line(row[column + 1]);
      if (!team || !nick || nick === '-' || !/^[1-5SCС]$/i.test(role)) continue;
      const mlbbId = mlbb ? line(row[column + 5]).match(/^\d{5,18}(?:\s|$)/)?.[0].trim() : '';
      team.players.push({
        key: mlbbId ? `mlbb:${mlbbId}` : `${personKey(team.name)}:${personKey(nick)}`, nick, slot: role,
        role: /^[1-5]$/.test(role) ? 'Основной' : role.toUpperCase() === 'S' ? 'Запасной' : 'Тренер',
        ...(mlbb ? { gameRole: line(row[column + 4]) } : {})
      });
    }
  }
  if (!teams.some(team => team.players.length)) throw new Error('На листе Team Rosters не найдены составы.');
  return teams.filter(team => team.players.length);
}

export const validMlbbSeed = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export async function connectMlbbCameras(teams, seed) {
  if (!validMlbbSeed(seed)) throw new Error('Нужна закрытая ссылка оператора MLBB.');
  const enc = new TextEncoder();
  const raw = Uint8Array.from(seed.match(/../g), pair => Number.parseInt(pair,16));
  const key = await crypto.subtle.importKey('raw',raw,{ name:'HMAC', hash:'SHA-256' },false,['sign']);
  const digest = async value => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('oneshot-mlbb-v1|'+value))),
    byte=>byte.toString(16).padStart(2,'0')).join('');
  for (const team of teams) {
    const secret = await digest('team:'+(team.mlbbTeamId || personKey(team.name)));
    const room = 'mlbb_'+secret.slice(0,14), password = secret.slice(14,34);
    Object.assign(team,{room,password});
    await Promise.all(team.players.map(async player=>{
      const id = 'mlbb_'+(await digest('player:'+player.key)).slice(0,24);
      Object.assign(player,{room,password,id,cameraOnly:true});
    }));
  }
  return teams;
}

// Roster names can change after camera links have already gone to the players.
const SEASON3_VDO_NICK_ALIASES = { 'ec2dw:sia': 'siaa' };

export function season3VdoAccess(teams, saved = {}) {
  const token = size => Array.from(crypto.getRandomValues(new Uint8Array(size)), byte =>
    byte.toString(16).padStart(2, '0')).join('');
  const access = { ...saved };
  for (const team of teams) {
    const name = personKey(team.name);
    const existing = Object.hasOwn(access, name) ? access[name] : null;
    const room = existing?.room || `cc3_${token(7)}`;
    const password = existing?.password || token(10);
    const ids = { ...existing?.ids };
    const rosterNicks = new Set(team.players.map(player => personKey(player.nick)));
    for (const player of team.players) {
      const nick = personKey(player.nick);
      const alias = SEASON3_VDO_NICK_ALIASES[`${name}:${nick}`];
      const accessNick = alias && !rosterNicks.has(alias) && Object.hasOwn(ids, alias) ? alias : nick;
      if (!Object.hasOwn(ids, accessNick)) ids[accessNick] = `${vdoId(player.nick).slice(0, 40)}_${token(4)}`;
      Object.assign(player, { room, password, id: ids[accessNick] });
    }
    Object.assign(team, { room, password });
    access[name] = { room, password, ids };
  }
  return access;
}

export function validateSeason3VdoAccess(value) {
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!object(value) || !Object.keys(value).length) return false;
  const rooms = new Set(), ids = new Set();
  for (const [name, team] of Object.entries(value)) {
    if (!name || name !== personKey(name) || !object(team) ||
        typeof team.room !== 'string' || !/^cc3_[a-f0-9]{14}$/.test(team.room) || rooms.has(team.room) ||
        typeof team.password !== 'string' || !/^[a-f0-9]{20}$/.test(team.password) || !object(team.ids)) return false;
    rooms.add(team.room);
    for (const [nick, id] of Object.entries(team.ids)) {
      if (nick !== personKey(nick) || typeof id !== 'string' || !/^\w{1,64}$/.test(id) || ids.has(id)) return false;
      ids.add(id);
    }
  }
  return true;
}

const TIME = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/;
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'];
const PLAYOFF_STAGES = [
  [/^quarter-?finals?\b/i, 'Четвертьфинал'], [/^semi-?finals?\b/i, 'Полуфинал'],
  [/^(?:3rd place|third[ -]place)/i, 'Матч за 3 место'], [/^grand final/i, 'Гранд-финал']
];

// The organizer's sheet ("Schedule (Group Stage)", "Schedule (Playoffs)")
// names its columns in a header row; each match row carries its own date.
function organizerColumns(v) {
  const find = test => v.findIndex(c => test(c.toLowerCase()));
  const cols = {
    stage: find(c => c === 'stage'), date: find(c => c === 'date'),
    time: find(c => c.startsWith('msk')),
    team1: find(c => c === 'team 1'), team2: find(c => c === 'team 2')
  };
  return Object.values(cols).every(i => i >= 0) ? cols : null;
}
function organizerDate(text) {
  if (/^\d{2}\.\d{2}$/.test(text)) return text;
  const parts = text.toLowerCase().split(/\s+/);
  if (parts.length !== 2) return '';
  const [monthName, day] = /^\d/.test(parts[0]) ? parts.reverse() : parts;
  const month = EN_MONTHS.findIndex(name => monthName === name || monthName === name.slice(0, 3));
  if (month < 0 || !/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > 31) return '';
  return `${day.padStart(2, '0')}.${String(month + 1).padStart(2, '0')}`;
}
function organizerStage(text) {
  const group = text.match(/\b([A-H])\d+$/);
  if (group) return { group: group[1], stage: `Группа ${group[1]}` };
  const playoff = PLAYOFF_STAGES.find(([pattern]) => pattern.test(text));
  const number = text.match(/\s(\d+)$/)?.[1];
  return {
    group: '',
    stage: playoff ? playoff[1] + (number ? ` ${number}` : '') : text
  };
}
// "PRIVATE (ex-RUBY)" in the organizer's sheet is "PRIVATE" in the rosters;
// but "Aces (ex-Black Phoenix)" may still be "Black Phoenix" there, so the old
// name is kept too (teamWas) and rosterMatch picks whichever the rosters have.
const teamName = text => text.replace(/\s*\(ex-[^)]*\)\s*$/i, '');
const teamWas = text => line(text.match(/\(ex-([^)]*)\)\s*$/i)?.[1]);
export function rosterMatch(match, names) {
  const pick = (name, was) => names.includes(name) ? name : was && names.includes(was) ? was : '';
  const team1 = pick(match.team1, match.team1Was), team2 = pick(match.team2, match.team2Was);
  return team1 && team2 && team1 !== team2 ? { ...match, team1, team2 } : null;
}

// Two layouts: the organizer's sheet (found by its header row, dated rows)
// and a day sheet «Матчи ДД.ММ» (B time, C/D teams, E group; no dates).
export function parseSchedule(rows, { includePending = false } = {}) {
  // The key names the match, not its row: a row inserted above it in the
  // sheet must not reset a veto in progress. Identical rows get a counter.
  const seen = new Map();
  let cols = null;
  return rows.flatMap(row => {
    const v = row.map(line);
    const header = organizerColumns(v);
    if (header) { cols = header; return []; }
    const match = cols ? {
      date: organizerDate(v[cols.date] || ''), time: v[cols.time] || '',
      team1: teamName(v[cols.team1] || ''), team2: teamName(v[cols.team2] || ''),
      team1Was: teamWas(v[cols.team1] || ''), team2Was: teamWas(v[cols.team2] || ''),
      ...organizerStage(v[cols.stage] || '')
    } : {
      date: '', time: v[1] || '', team1: v[2] || '', team2: v[3] || '',
      group: v[4] || '',
      stage: /^[A-H]$/.test(v[4] || '') ? `Группа ${v[4]}` : v[4] || ''
    };
    const time = match.time.match(TIME);
    match.time = time && Number(time[1]) <= 23 ? `${time[1].padStart(2, '0')}:${time[2]}` : '';
    if (includePending && cols) {
      if (!match.date || !match.stage) return [];
    } else if (!match.team1 || !match.team2 || !match.time) return [];
    const fields = [match.date, match.time, match.team1, match.team2, match.stage];
    const id = JSON.stringify(fields);
    const repeat = seen.get(id) || 0;
    seen.set(id, repeat + 1);
    return [{ ...match, key: JSON.stringify([...fields, repeat]) }];
  });
}

export function season3Schedule(rows, teams, format = 'BO3') {
  const names = new Map(teams.map(team => [personKey(team.name), team.name]));
  return parseSchedule(rows, { includePending: true }).map(match => {
    const a = names.get(personKey(match.team1)) || names.get(personKey(match.team1Was));
    const b = names.get(personKey(match.team2)) || names.get(personKey(match.team2Was));
    return { ...match, team1: a || match.team1, team2: b || match.team2,
      unavailable: !a || !b || a === b, format };
  });
}

const MONTHS = [/^январ/, /^феврал/, /^март/, /^апрел/, /^ма[йя]$/, /^июн/,
  /^июл/, /^август/, /^сентябр/, /^октябр/, /^ноябр/, /^декабр/];

// Day the schedule sheet is for, from its title ("Матчи 14 октября 2026"
// or "Матчи 14.10"), as "DD.MM"; '' when the sheet does not say.
export function scheduleDay(rows) {
  for (const row of rows.slice(0, 6)) {
    for (const cell of row) {
      const text = line(cell).toLowerCase();
      if (!/матч|расписан|schedule/.test(text)) continue;
      const word = text.match(/(\d{1,2})\s+([а-яё]+)/);
      const month = word ? MONTHS.findIndex(m => m.test(word[2])) : -1;
      const numeric = text.match(/(\d{1,2})\.(\d{1,2})(?!\d)/);
      const [day, mon] = month >= 0 ? [Number(word[1]), month + 1] :
        numeric ? [Number(numeric[1]), Number(numeric[2])] : [0, 0];
      if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12) {
        return `${String(day).padStart(2, '0')}.${String(mon).padStart(2, '0')}`;
      }
    }
  }
  return '';
}

export function defaultLineup(team) {
  if (team?.players.some(p => Number.isInteger(p.slot))) {
    return Array.from({ length: LAN_SEATS }, (_, index) => {
      const candidates = team.players.filter(p => p.slot === index + 1);
      return candidates.length === 1 ? candidates[0].key : '';
    });
  }
  return team?.players.filter(p => p.role === 'Основной')
    .slice(0, 5).map(p => p.key) || [];
}
export function lineupCandidates(team) { return team?.players || []; }
export function roleSuffix(p) {
  return p.role === 'Тренер' ? ' (тренер)' :
    p.role === 'Запасной' ? ' (запасной)' : '';
}
export function selectedPlayers(team, keys) {
  return keys.map(key => team?.players.find(p => p.key === key) || null);
}
export function validatePlayers(players) {
  if (players.length !== 5 || players.some(p => !p)) {
    return 'Выбери ровно пять игроков в команде.';
  }
  if (new Set(players.map(p => p.key)).size !== 5) {
    return 'Один игрок выбран несколько раз.';
  }
  if (players.some(p => !p.room || !p.id)) {
    return 'У игрока не указан ID потока или room.';
  }
  if (new Set(players.map(p => p.id)).size !== 5) {
    return 'Повторяется ID видеопотока.';
  }
  return '';
}
export function validateMatch(a, b, ka, kb) {
  if (!a || !b) return 'Выбери две команды.';
  if (a.name === b.name) return 'Выбери разные команды.';
  const pa = selectedPlayers(a, ka), pb = selectedPlayers(b, kb);
  const error = validatePlayers(pa) || validatePlayers(pb);
  if (error) return error;
  if (new Set([...pa, ...pb].map(p => p.key)).size !== 10) {
    return 'Один игрок выбран в обеих командах.';
  }
  if (new Set([...pa, ...pb].map(p => p.id)).size !== 10) {
    return 'У каждого из десяти игроков должен быть свой ID видеопотока.';
  }
  return '';
}

// &transparent and &cleanoutput: until the player connects the camera shows
// nothing, so the player card under it (card.html) stays visible.
// A team's room password: without it VDO.Ninja finds none of the room's
// streams, so players of one team cannot open another team's cameras.
function roomPassword(x) {
  return x?.password ? `&password=${encodeURIComponent(x.password)}` : '';
}
export function viewUrl(p) {
  return `https://vdo.ninja/?view=${encodeURIComponent(p.id)}&solo=1&room=${encodeURIComponent(p.room)}${roomPassword(p)}&mutespeaker&codec=h264&cleanoutput&transparent${p.lanOnly === true ? '&lanonly' : ''}`;
}
export function pushUrl(p) {
  if (p.rowRoom === true) {
    // VDO aliases make the link easy to enter on a venue PC. Room guests
    // can see one another; the legacy &broadcast flag would hide them.
    return `https://vdo.ninja/?room=${encodeURIComponent(p.room)}&id=${encodeURIComponent(p.id)}${roomPassword(p)}`;
  }
  // Muting does not prevent VDO from requesting microphone access at startup.
  const capture = p.cameraOnly ? '&webcam&ado=0' : '';
  return `https://vdo.ninja/?room=${encodeURIComponent(p.room)}${roomPassword(p)}&broadcast&do&mute&mutespeaker${capture}${p.lanOnly === true ? '&lanonly' : ''}&push=${encodeURIComponent(p.id)}`;
}
export function directorUrl(team) {
  return `https://vdo.ninja/?director=${encodeURIComponent(team.room)}${roomPassword(team)}&mute&mutespeaker`;
}
export const DEFAULT_CAMERA_FRAME = 'inner43';
export const DEFAULT_CAMERA_LAYOUT_FRAME = 'wide';
const CAMERA_EDGE_BLEED = 20;
export const CAMERA_FRAMES = {
  // Keep the preset key for saved settings. The 300 px side margins frame
  // the camera, which runs from the top to the bottom of the canvas.
  inner43: { x:300, y:0, width:1320, height:1080 },
  full43: { x:240, y:0, width:1440, height:1080 },
  wide: { x:0, y:0, width:1920, height:1080 },
  // A square crop is centered on the 1920×1080 canvas. OBS can place this
  // source anywhere later without stretching it.
  square: { x:420, y:0, width:1080, height:1080 }
};
export function cameraRect(value) {
  if (!value || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key]))) return null;
  const clamp = (n, min, max) => Math.round(Math.max(min, Math.min(max, n)));
  return {
    x: clamp(value.x, -7680, 7680), y: clamp(value.y, -4320, 4320),
    width: clamp(value.width, 16, 7680), height: clamp(value.height, 16, 4320)
  };
}
export function cameraFrame(value = DEFAULT_CAMERA_FRAME) {
  return cameraRect(value) || { ...CAMERA_FRAMES[typeof value==='string' && Object.hasOwn(CAMERA_FRAMES,value) ? value : DEFAULT_CAMERA_FRAME] };
}
export function normalizeCamera(value) {
  const percent = number => Number.isFinite(number) ? Math.max(0,Math.min(100,number)) : 50;
  const placement = cameraRect(value?.placement);
  return {rotation:[0,90,180,270].includes(value?.rotation) ? value.rotation : 0,
    panX:percent(value?.panX),panY:percent(value?.panY),
    zoom:Number.isFinite(value?.zoom) ? Math.round(Math.max(1,Math.min(3,value.zoom))*100)/100 : 1,
    ...(value?.portrait === true ? { portrait: true } : {}),
    ...(placement ? { placement } : {})};
}
export function cameraSourceSize(camera) {
  return camera?.portrait === true ? { width:1080, height:1920 } : { width:1920, height:1080 };
}
export function cameraPlacement(camera, frame, fullSource = false) {
  const bounds=cameraFrame(frame);
  if(!fullSource)return bounds;
  const { placement, portrait, rotation }=normalizeCamera(camera);
  if(placement)return placement;
  const quarter=rotation===90 || rotation===270;
  if(!portrait && !quarter)return bounds;
  const ratio=!!portrait!==quarter ? 9/16 : 16/9;
  const height=Math.min(bounds.height,Math.round(bounds.width/ratio));
  const width=Math.min(bounds.width,Math.round(height*ratio));
  return { x:bounds.x+Math.floor((bounds.width-width)/2), y:bounds.y+Math.floor((bounds.height-height)/2), width, height };
}
export function turnCameraPlacement(placement, from, to) {
  if(!placement || (from%180===0)===(to%180===0))return placement;
  const {x,y,width,height}=placement;
  const offset=Math.trunc((width-height)/2);
  return cameraRect({ x:x+offset, y:y-offset, width:height, height:width });
}
// VDO's supported cover/base64css URL options and style iframe message use
// this same CSS. Only normalized numbers enter it. Pan follows screen axes
// after rotation, rather than making "left" move up on a sideways camera.
export function cameraCss(value, frame = DEFAULT_CAMERA_FRAME, fullSource = false) {
  const c=normalizeCamera(value);
  let x=c.panX,y=c.panY;
  if(c.rotation===90)[x,y]=[y,100-x];
  else if(c.rotation===180)[x,y]=[100-x,100-y];
  else if(c.rotation===270)[x,y]=[100-y,x];
  if (fullSource) return 'html,body{background:transparent!important;overflow:hidden!important;}' +
    `video{width:100%!important;height:100%!important;object-fit:contain!important;object-position:${x}% ${y}%!important;` +
    `scale:${c.zoom}!important;transform-origin:${x}% ${y}%!important;}`;
  const {width, height} = cameraFrame(frame);
  const bleed = 1 + 2 * CAMERA_EDGE_BLEED / Math.min(width, height);
  const scale = Number((c.zoom * bleed).toFixed(6));
  // Center the extra scale independently of the operator's zoom anchor.
  const offset = position => Number(((position - 50) * (bleed - 1)).toFixed(6));
  return 'html,body{background:transparent!important;overflow:hidden!important;}' +
    `video{object-fit:cover!important;object-position:${x}% ${y}%!important;scale:${scale}!important;` +
    `transform-origin:${x}% ${y}%!important;translate:${offset(x)}% ${offset(y)}%!important;}`;
}
export function normalizeVdoOptions(options = {}) {
  const bitrate = Math.max(500, Math.min(8000, Number(options.bitrate) || 2500));
  const fps = [24, 30, 60].includes(Number(options.fps)) ? Number(options.fps) : 30;
  const codec = ['h264', 'vp8', 'vp9'].includes(options.codec) ? options.codec : 'h264';
  // enabled: the LAN mode switch — tuning parameters reach the URL only then.
  return { enabled: options.enabled === true, bitrate, fps, codec, lowLatency: options.lowLatency !== false };
}
export function cameraViewUrl(player, vdoOptions = {}, frame = DEFAULT_CAMERA_FRAME, fullSource = false) {
  const c=normalizeCamera(player?.camera);
  const options=normalizeVdoOptions(vdoOptions);
  const base=viewUrl(player).replace('&codec=h264', `&codec=${options.codec}`);
  const url=fullSource ? base : base+'&cover';
  const tuned=options.enabled === true ? `&bitrate=${options.bitrate}&fps=${options.fps}${options.lowLatency ? '&lowlatency' : ''}` : '';
  return url+tuned+'&b64css='+encodeURIComponent(btoa(cameraCss(c, frame, fullSource)));
}
export function cameraGeometry(player, frame = DEFAULT_CAMERA_FRAME, fullSource = false) {
  const {rotation}=normalizeCamera(player?.camera);
  const rect=cameraPlacement(player?.camera, frame, fullSource);
  const quarter=rotation===90 || rotation===270;
  return {rotation,
    x:rect.x+(rotation===90 || rotation===180 ? rect.width : 0),
    y:rect.y+(rotation===180 || rotation===270 ? rect.height : 0),
    width:quarter ? rect.height : rect.width,
    height:quarter ? rect.width : rect.height};
}

export function cameraInput(player, frame, vdoOptions = {}, fullSource = false) {
  const geometry = cameraGeometry(player, frame, fullSource);
  return { geometry, settings: {
    url: cameraViewUrl(player, vdoOptions, frame, fullSource),
    ...(fullSource ? cameraSourceSize(player?.camera) : { width:geometry.width, height:geometry.height })
  } };
}
// A fresh stream ID for one player when their link leaked: nick letters
// (VDO.Ninja keeps only letters, digits and _) plus 6 random characters.
export function newStreamId(nick, random = n => crypto.getRandomValues(new Uint8Array(n))) {
  const base = line(nick).normalize('NFKD').replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || 'cam';
  const tail = [...random(6)].map(b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  return `${base}_${tail}`;
}
// New IDs live in the browser until someone writes them into the sheet
// (column E). saved: { [player.key]: { id, was, manual? } } — manual: the ID
// the player really joined with, typed by hand. An entry counts only
// while the sheet still has the ID it replaced; once the sheet holds the
// new ID, or anything else, the sheet wins and the entry is dropped.
export function applyStreamIds(teams, saved) {
  const kept = {};
  const entries = saved && typeof saved === 'object' ? saved : {};
  const result = teams.map(team => ({
    ...team,
    players: team.players.map(p => {
      const entry = Object.hasOwn(entries, p.key) ? entries[p.key] : null;
      if (!entry || typeof entry.id !== 'string' || !/^\w{1,64}$/.test(entry.id) ||
          entry.was !== p.id || entry.id === p.id) return p;
      kept[p.key] = { id: entry.id, was: entry.was, ...(entry.manual ? { manual: true } : {}) };
      return { ...p, id: entry.id, sheetId: p.id, ...(entry.manual ? { manualId: true } : {}) };
    })
  }));
  return { teams: result, saved: kept };
}
// LAN: no sheets, and a camera belongs to a seat (one PC), not to a player.
// Seat streams are fixed for the whole event: <prefix>a1…a5 for the first
// team's seats, <prefix>b1…b5 for the second's; the room is the prefix.
// Teams are typed by hand, one per line: «Команда: ник1, ник2, …». The
// first five nicks play, the rest are substitutes.
export const LAN_SEATS = 5;
// The event's own look: a name (captain links, texts) and three colours for the
// cards; empty = the CyberClash defaults of the card page.
const HEX6 = /^#[0-9a-f]{6}$/i;
export function eventProfile(value) {
  const v = value && typeof value === 'object' ? value : {};
  const color = x => typeof x === 'string' && HEX6.test(x) ? x.toLowerCase() : '';
  return {
    name: typeof v.name === 'string' ? line(v.name).slice(0, 60) : '',
    accent: color(v.accent), deep: color(v.deep), black: color(v.black)
  };
}
// The event's data, edited on the panel. Teams and players keep a stable id, so
// a renamed team keeps its logo, photos and lineups. Older versions kept the
// teams as text («Команда: ник1, ник2, …»); that text becomes teams once.
const LAN_ID = /^[a-z0-9]{1,16}$/;
export const LAN_LIMITS = Object.freeze({ teams: 40, players: 12, matches: 40 });
export const MATCH_FORMATS = ['BO1', 'BO2', 'BO3', 'BO5'];
export const lanPlayerSlot = value => Number.isInteger(value) && value >= 1 && value <= LAN_SEATS ? value : 0;
function lanTeamsOf(value) {
  const ids = new Set();
  const fresh = id => typeof id === 'string' && LAN_ID.test(id) && !ids.has(id) && Boolean(ids.add(id));
  return (Array.isArray(value) ? value : []).filter(t => t && typeof t === 'object' && fresh(t.id))
    .slice(0, LAN_LIMITS.teams).map(t => ({
      id: t.id, name: typeof t.name === 'string' ? line(t.name).slice(0, 60) : '',
      players: (Array.isArray(t.players) ? t.players : []).filter(p => p && typeof p === 'object' && fresh(p.id))
        .slice(0, LAN_LIMITS.players).map(p => ({
          id: p.id, nick: typeof p.nick === 'string' ? line(p.nick).slice(0, 40) : '',
          ...(Object.hasOwn(p, 'slot') ? { slot: lanPlayerSlot(p.slot) } : {})
        }))
    }));
}
function lanMatchesOf(value, teams) {
  const teamIds = new Set(teams.map(t => t.id)), ids = new Set();
  return (Array.isArray(value) ? value : []).filter(m => m && typeof m === 'object' &&
    typeof m.id === 'string' && LAN_ID.test(m.id) && !ids.has(m.id) && Boolean(ids.add(m.id)))
    .slice(0, LAN_LIMITS.matches).map(m => ({
      id: m.id,
      time: typeof m.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time) ? m.time : '',
      stage: typeof m.stage === 'string' ? line(m.stage).slice(0, 100) : '',
      a: teamIds.has(m.a) ? m.a : '', b: teamIds.has(m.b) && m.b !== m.a ? m.b : '',
      format: MATCH_FORMATS.includes(m.format) ? m.format : 'BO3'
    }));
}
// The old text roster as teams, with ids t1, t1p1… (nothing typed: none).
function teamsFromText(text) {
  try {
    return parseLanRoster(text).map((team, i) => ({
      id: `t${i + 1}`, name: team.name, players: team.players.map((p, j) => ({ id: `t${i + 1}p${j + 1}`, nick: p.nick }))
    }));
  } catch { return []; }
}
export function lanConfig(value) {
  const v = value && typeof value === 'object' ? value : {};
  const prefix = typeof v.prefix === 'string' && /^[a-z0-9]{2,12}$/.test(v.prefix) ? v.prefix : '';
  const password = typeof v.password === 'string' ? line(v.password).slice(0, 40) : '';
  const teams = Array.isArray(v.teams) ? lanTeamsOf(v.teams) : lanTeamsOf(teamsFromText(typeof v.text === 'string' ? v.text.slice(0, 20000) : ''));
  const seatMap = {};
  for (const [seat, position] of Object.entries(v.seatMap ?? {})) {
    if (!/^(?:[AB][1-5]|PC[1-9]\d{0,15})$/.test(seat) || !position || typeof position !== 'object') continue;
    const label = typeof position.label === 'string' ? line(position.label).slice(0, 24) : '';
    const id = typeof position.id === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(position.id) ? position.id : '';
    const { x, y } = position;
    const hasPoint = [x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 1);
    if (label || hasPoint || id) seatMap[seat] = { ...(label ? { label } : {}), ...(hasPoint ? { x, y } : {}), ...(id ? { id } : {}) };
  }
  const broadcasts = v.broadcasts || LAN_DEFAULT_BROADCASTS;
  return { on: v.on === true && Boolean(prefix), prefix, password, teams, matches: lanMatchesOf(v.matches, teams),
    event: eventProfile(v.event), broadcasts, ...(Object.keys(seatMap).length ? { seatMap } : {}) };
}

export function mergeLanSchedule(lan, schedule, format) {
  const teams = [...lan.teams], matches = [...lan.matches];
  const byName = new Map(teams.map(team => [personKey(team.name), team.id]));
  const ids = new Set(teams.flatMap(team => [team.id, ...team.players.map(player => player.id)]));
  const matchIds = new Set(matches.map(match => match.id));
  // The earlier event files omitted the date. Their time + broadcast
  // still identifies the same slot, even after the operator fills in a finalist.
  const slot = match => {
    const channel = match.stage.match(/^(?:\d{2}\.\d{2} · )?(?:CS2 )?(?:Эфир|Трансляция) (\d+) ·/u)?.[1];
    return channel && `${match.time}/${channel}`;
  };
  const occupied = new Set(matches.map(slot).filter(Boolean));
  let teamNumber = 0;
  for (const match of schedule) {
    if (matches.length >= LAN_LIMITS.matches) break;
    if (matchIds.has(match.id) || occupied.has(slot(match))) continue;
    const names = [match.team1, match.team2].filter(Boolean);
    const missing = names.filter(name => !byName.has(personKey(name)));
    if (teams.length + missing.length > LAN_LIMITS.teams) continue;
    for (const name of missing) {
      let id;
      do { id = `schedulet${++teamNumber}`; } while (ids.has(id));
      ids.add(id);
      byName.set(personKey(name), id);
      teams.push({ id, name, players: [] });
    }
    matches.push({ id: match.id, time: match.time, stage: match.stage,
      a: byName.get(personKey(match.team1)) || '', b: byName.get(personKey(match.team2)) || '', format });
    matchIds.add(match.id);
    if (slot(match)) occupied.add(slot(match));
  }
  return { ...lan, teams, matches };
}
// A new id for a team, player or match; random bytes from the caller.
export function lanId(bytes, taken = []) {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const id = 'x' + Array.from(bytes, b => letters[b % letters.length]).join('').slice(0, 10);
  return taken.includes(id) ? id + taken.length.toString(36) : id;
}
// Short and easy to type by hand on a seat's PC: no 0/o, 1/l/i look-alikes.
export function newLanPrefix(bytes) {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(bytes, b => letters[b % letters.length]).join('').slice(0, 12).padEnd(2, 'a');
}
// The teams as the panel uses them (like parseTeams for the sheets): a team
// without a name and a player without a nick are not ready yet; a name already
// taken is skipped. Keys use the ids, so renaming changes no lineup.
export function lanTeams(lan) {
  const teams = [], skipped = [], names = new Set();
  for (const team of lan.teams) {
    if (!team.name) continue;
    if (names.has(team.name.toLowerCase())) { skipped.push(`команда ${team.name} уже есть`); continue; }
    names.add(team.name.toLowerCase());
    const nicks = new Set(), players = [];
    const explicitSlots = team.players.some(p => Object.hasOwn(p, 'slot'));
    for (const p of team.players) {
      if (!p.nick) continue;
      if (nicks.has(p.nick.toLowerCase())) { skipped.push(`${team.name}: ник ${p.nick} повторяется`); continue; }
      nicks.add(p.nick.toLowerCase());
      players.push({
        key: JSON.stringify(['lan', team.id, p.id]), playerId: p.id,
        slot: explicitSlots ? lanPlayerSlot(p.slot) : '', nick: p.nick, id: '', room: '', password: '',
        role: explicitSlots ? (p.slot ? 'Основной' : '') : players.length < LAN_SEATS ? 'Основной' : 'Запасной'
      });
    }
    teams.push({ name: team.name, teamId: team.id, room: '', password: '', players });
  }
  teams.skipped = skipped;
  if (!teams.length) throw new Error('Добавь команды во вкладке «Команды».');
  return teams;
}
// The event's matches in the shape of the sheets schedule (the match picker
// takes both); a match waits until both of its teams are chosen.
export function lanSchedule(lan) {
  const name = Object.fromEntries(lan.teams.map(t => [t.id, t.name]));
  return lan.matches.filter(m => name[m.a] && name[m.b]).map(m => ({
    date: '', time: m.time, team1: name[m.a], team2: name[m.b], stage: m.stage, format: m.format,
    matchId: m.id, key: JSON.stringify(['lan-match', m.id])
  }));
}
export function parseLanRoster(text) {
  const teams = [], skipped = [], names = new Set();
  String(text ?? '').split(/\r?\n/).forEach((raw, index) => {
    const row = line(raw);
    if (!row || row.startsWith('#')) return;
    const at = row.indexOf(':');
    const name = at > 0 ? line(row.slice(0, at)) : '';
    const nicks = at > 0 ? row.slice(at + 1).split(',').map(line).filter(Boolean) : [];
    if (!name || !nicks.length) {
      skipped.push(`строка ${index + 1}: нужно «Команда: ник1, ник2, …»`);
      return;
    }
    if (name.length > 60 || names.has(name.toLowerCase())) {
      skipped.push(`строка ${index + 1}: ${name.length > 60 ? 'слишком длинное название' : `команда ${name} уже есть`}`);
      return;
    }
    names.add(name.toLowerCase());
    const seen = new Set(), players = [];
    for (const nick of nicks) {
      if (nick.length > 40 || seen.has(nick.toLowerCase())) {
        skipped.push(`${name}: ${nick.length > 40 ? 'слишком длинный ник' : `ник ${nick} повторяется`}`);
        continue;
      }
      seen.add(nick.toLowerCase());
      players.push({
        key: JSON.stringify(['lan', name, nick]), slot: '', nick, id: '', room: '', password: '',
        role: players.length < LAN_SEATS ? 'Основной' : 'Запасной', sourceRow: index + 1
      });
    }
    teams.push({ name, room: '', password: '', players, sourceRow: index + 1 });
  });
  teams.skipped = skipped;
  if (!teams.length) throw new Error('Добавь команды в окне «ЛАН»: одна строка — «Команда: ник1, ник2, …».');
  return teams;
}
export function lanSeatId(prefix, side, index) {
  return vdoId(`${prefix}${side}${index + 1}`);
}
export function lanStageBroadcast(stage) {
  return Number(String(stage ?? '').match(/(?:Эфир|Трансляция)\s+(\d+)/iu)?.[1]) || 0;
}
export const LAN_DEFAULT_BROADCASTS = [
  { seats: { a: [0, 1, 2, 3, 4], b: [15, 16, 17, 18, 19] } },
  { seats: { a: [5, 6, 7, 8, 9], b: [20, 21, 22, 23, 24] } },
  { seats: { a: [10, 11, 12, 13, 14], b: [25, 26, 27, 28, 29] } }
];
export function venuePcNumber(group, index) {
  return group.firstPc + (group.reversed ? LAN_SEATS - 1 - index : index);
}
export function venueCameraRows(event) {
  return event?.seating?.flatMap(hall => hall.groups.map(group => {
    const rowNumber = Math.floor((group.firstPc - 1) / LAN_SEATS) + 1;
    return {
      ...group, rowNumber,
      ...(event.cameras?.rowRooms === 'numbered' ? { room: `${rowNumber}row` } : {}),
      lanOnly: event.cameras?.lanOnlyBroadcasts?.includes(group.broadcast) ?? false
    };
  })) || [];
}
// The team as it sits this match: players picked for its seats get that
// seat's stream; everyone else has none.
export function seatTeam(team, side, keys, lan, groups = []) {
  if (!team) return team;
  const password = lan.password || '';
  const row = groups.find(group => group.side.toLowerCase() === side);
  const room = row?.room || lan.prefix;
  const restriction = row?.lanOnly || lan.lanOnly ? { lanOnly: true } : {};
  return {
    ...team, room, password,
    players: team.players.map(p => {
      const i = keys.indexOf(p.key);
      return i >= 0 && i < LAN_SEATS ?
        { ...p, ...restriction, ...(row?.room ? { rowRoom: true, pc: venuePcNumber(row, i) } : {}), id: row?.room ? (lan.seatMap?.[`PC${venuePcNumber(row, i)}`]?.id || vdoId(`${venuePcNumber(row, i)}pc`)) : lanSeatId(room, side, row ? venuePcNumber(row, i) - 1 : i), room, password, seat: `${side.toUpperCase()}${i + 1}` } :
        { ...p, id: '', room, password, seat: '' };
    })
  };
}
// The ten links to open once on the seats' PCs.
export function lanSeatLinks(lan, groups = []) {
  const rows = groups.length ? groups : [{ side: 'A' }, { side: 'B' }];
  return rows.flatMap(row => Array.from({ length: LAN_SEATS }, (_, i) => {
    const { side, firstPc } = row;
    const pc = firstPc && venuePcNumber(row, i);
    const room = row.room || lan.prefix;
    const seat = { room, password: lan.password || '', ...(row.room ? { rowRoom: true } : {}), id: row.room ? (lan.seatMap?.[`PC${pc}`]?.id || vdoId(`${pc}pc`)) : lanSeatId(room, side.toLowerCase(), pc ? pc - 1 : i), lanOnly: row.lanOnly || lan.lanOnly };
    const key = `${side}${i + 1}`;
    return { ...lan.seatMap?.[pc ? `PC${pc}` : key], ...(pc ? { pc } : {}), seat: key, room, id: seat.id, push: pushUrl(seat), view: viewUrl(seat) };
  }));
}

// The card page lives on the panel's own site; the artifact has no site of
// its own, so its JSON points at the public panel.
export const DEFAULT_CARD_BASE = 'https://oneshot-panel.pages.dev';
export function cardUrl(p, base = DEFAULT_CARD_BASE) {
  const url = new URL('/card.html', base);
  url.searchParams.set('team', line(p.team));
  url.searchParams.set('nick', line(p.nick));
  return url.href;
}
// Matches a roster nick or team to assets/players and assets/teams:
// case, spaces and punctuation do not count ("Nuclear TigeRES" = "nuclear-tigeres").
export function personKey(value) {
  return line(value).normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}
// One card per player of a match: the key of a ready-made card page (LAN).
export const cardKey = (team, nick) => personKey(team) + '|' + personKey(nick);
// A ready card is only ever a data: page; anything else in its place is ignored.
export const readyCard = (docs, key) => {
  const doc = docs?.[key];
  return typeof doc === 'string' && doc.startsWith('data:text/html;charset=utf-8,') ? doc : '';
};
// card.js and scripts/build_match_packages.mjs pick the same files.
// A file name from the catalogs never leaves its assets folder.
const assetFile = file =>
  typeof file === 'string' && /^[\w.-]+\.(png|jpe?g|webp)$/i.test(file);
// Entries of assets/players/players.json for one player: nick or alias, in the
// same team when one is given. Identity comes before file availability: a
// namesake in another team never supplies a photo when this one has none.
export function photoMatches(players, team, nick) {
  const key = personKey(nick);
  if (!key || !Array.isArray(players)) return [];
  return players.filter(p => p && typeof p === 'object' &&
    (!line(team) || personKey(p.team) === personKey(team)) &&
    [p.nick, ...(Array.isArray(p.aliases) ? p.aliases : [])]
      .some(name => personKey(name) === key));
}
export function playerPhoto(players, team, nick) {
  const matches = photoMatches(players, team, nick);
  return matches.length === 1 && assetFile(matches[0].file) ? matches[0].file : '';
}
// assets/teams/teams.json maps a team name to its logo file.
export function teamLogo(logos, team) {
  if (!logos || typeof logos !== 'object') return '';
  const found = Object.entries(logos).find(([name, file]) =>
    personKey(name) === personKey(team) && assetFile(file));
  return found ? found[1] : '';
}
// The team's HLTV page (assets/teams/hltv.json: name → URL); only
// https://www.hltv.org/team/<id>/<slug> addresses are taken.
export function teamHltv(pages, team) {
  if (!pages || typeof pages !== 'object') return '';
  // Accents do not count either here: «Honved» finds «Honvéd».
  const key = value => personKey(String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, ''));
  const found = Object.entries(pages).find(([name, url]) => key(name) === key(team) &&
    typeof url === 'string' && /^https:\/\/www\.hltv\.org\/team\/\d+\/[a-z0-9-]+$/.test(url));
  return found ? found[1] : '';
}
// Slot order only: the observer gets the cameras from the OBS JSON.
export function observerText(a, b, pa, pb) {
  const slot = (p, i) => `${i + 1}. ${i < 5 ? a.name : b.name} — ${p.nick}`;
  return `${a.name} — ${b.name}\n\n` +
    pa.map((p, i) => slot(p, i)).join('\n') + '\n\n' +
    pb.map((p, i) => slot(p, i + 5)).join('\n');
}
function markdown(value) {
  return line(value).replace(/[\\[\]*_~`<>#!()]/g, '\\$&');
}
// The fragment stays out of server requests. Encoding is not encryption.
export function camLink(p, origin) {
  const flags = (p.cameraOnly ? 1 : 0) | (p.lanOnly === true ? 2 : 0) | (p.rowRoom === true ? 4 : 0);
  const compact = flags === 1 && /^mlbb_[a-f0-9]{14}$/.test(p.room) &&
    /^mlbb_[a-f0-9]{24}$/.test(p.id) && /^[a-f0-9]{20}$/.test(p.password);
  const data = compact ? Uint8Array.from((p.room.slice(5) + p.id.slice(5) + p.password).match(/../g), pair => parseInt(pair,16))
    : new TextEncoder().encode(JSON.stringify([p.room, p.id, p.password || '', flags]));
  const token = btoa(Array.from(data, b => String.fromCharCode(b)).join(''))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return new URL('/cam#' + (compact ? 'C' : 'P') + token, origin).href;
}

export function camTarget(hash) {
  if (!/^#[CP][a-zA-Z0-9_-]+$/.test(hash)) return null;
  try {
    const raw = atob(hash.slice(2).replaceAll('-', '+').replaceAll('_', '/'));
    if (hash[1] === 'C') {
      if (raw.length !== 29) return null;
      const hex = Array.from(raw, c => c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
      return pushUrl({room:'mlbb_'+hex.slice(0,14), id:'mlbb_'+hex.slice(14,38), password:hex.slice(38), cameraOnly:true});
    }
    const data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
    if (!Array.isArray(data) || data.length !== 4 || !data.slice(0,3).every(v => typeof v === 'string')) return null;
    const [room, id, password, flags] = data;
    if (!Number.isInteger(flags) || flags < 0 || flags > 7) return null;
    return room && id ? pushUrl({room, id, password, cameraOnly:flags & 1, lanOnly:!!(flags & 2), rowRoom:!!(flags & 4)}) : null;
  } catch { return null; }
}

// One player's line, the same as in the team text: for a direct message.
export function playerLine(p, origin = null) {
  return `**${markdown(p.nick)}** ${origin ? camLink(p, origin) : pushUrl(p)}`;
}
export function playerText(team, players, origin = null) {
  const instructions = players.some(player => player?.cameraOnly) ?
    'Open your link, allow camera access and click Start.' : 'Open your link and turn on your camera.';
  return `## ${markdown(team.name)}\n${instructions}\n\n` +
    players.filter(Boolean).map(p => playerLine(p, origin)).join('\n');
}

export function validateMetadata(time, stage) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return 'Укажи время матча в формате ЧЧ:ММ.';
  }
  if (!line(stage)) return 'Укажи стадию матча для имени файла.';
  return '';
}
export function safeFilename(a, b, time, stage) {
  const error = validateMetadata(time, stage);
  if (error) throw new Error(error);
  // No spaces: parts are joined by "_", spaces inside a part become "-".
  const safe = value => {
    const clean = line(value).normalize('NFC')
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
      .replace(/\s+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+/, '');
    let result = '';
    for (const char of clean) {
      if (new TextEncoder().encode(result + char).length > 70) break;
      result += char;
    }
    return result.replace(/[-.]+$/g, '') || 'Матч';
  };
  return `${time.replace(':', '-')}_${safe(stage)}_${safe(a)}_vs_${safe(b)}.json`;
}

function fitItem(item, x = 0, y = 0, width = 1920, height = 1080) {
  Object.assign(item, {
    rot: 0, align: 5,
    pos: { x, y },
    pos_rel: { x: (x - 960) / 540, y: (y - 540) / 540 },
    scale: { x: 1, y: 1 },
    scale_rel: { x: 1, y: 1 },
    scale_ref: { x: 1920, y: 1080 },
    bounds_type: 2, bounds_align: 0, bounds_crop: false,
    bounds: { x: width, y: height },
    bounds_rel: { x: width / 540, y: height / 540 },
    crop_left: 0, crop_right: 0, crop_top: 0, crop_bottom: 0
  });
}

function sceneUuid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // randomUUID is absent in some embedded browsers and HTTP LAN previews;
  // getRandomValues is available there and still produces a proper v4 UUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(n => n.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export const MLBB_BACKDROP_NAME = 'MLBB · Фон';
export const MLBB_PORTRAIT_RECT = Object.freeze({ x: 400, y: 0, width: 1120, height: 1080 });
export function mlbbPortraitUrl(player, base = DEFAULT_CARD_BASE) {
  const url = new URL('/assets/mlbb/portrait.html',base);
  if (player.customPortrait) {
    if (player.portraitFile) url.searchParams.set('file',player.portraitFile);
  } else if (typeof player.portraitFile === 'string' && /^[a-f0-9]{16}\.webp$/.test(player.portraitFile)) {
    url.searchParams.set('asset', player.portraitFile);
  } else url.searchParams.set('player',cardKey(player.team,player.nick));
  // A new portrait URL makes OBS reopen an already active browser source.
  url.searchParams.set('v', '5');
  return url.href;
}
export function buildObs(template, a, b, ka, kb,
                         uuidFn = sceneUuid,
                         { cardBase = DEFAULT_CARD_BASE, includeCards = false, cameraFrame: frame = DEFAULT_CAMERA_FRAME, cardDocs = {}, vdoOptions = {}, fullSource = false, mlbb = false, operatorScenes = false } = {}) {
  const error = validateMatch(a, b, ka, kb);
  if (error) throw new Error(error);
  if (!Array.isArray(template?.sources)) {
    throw new Error('Некорректный шаблон OBS.');
  }
  const d = structuredClone(template);
  const byId = new Map(d.sources.map(s => [s.uuid, s]));
  const byName = new Map(d.sources.map(s => [s.name, s]));
  const used = new Set(), names = new Map();
  const players = [
    ...selectedPlayers(a, ka).map(p => ({ ...p, team: a.name })),
    ...selectedPlayers(b, kb).map(p => ({ ...p, team: b.name }))
  ];
  players.forEach((p, i) => {
    const scene = byName.get(`Игрок ${i + 1}`);
    if (scene?.id !== 'scene' ||
        !Array.isArray(scene.settings?.items)) {
      throw new Error(`В шаблоне отсутствует сцена игрока ${i + 1}.`);
    }
    const items = scene.settings.items.filter(it =>
      byId.get(it.source_uuid)?.id === 'browser_source'
    );
    if (items.length !== 1) {
      throw new Error('В сцене игрока должен быть ровно один источник браузера.');
    }
    const item = items[0];
    if (mlbb) scene.settings.items = [item];
    const cardSource = includeCards || mlbb ? structuredClone(byId.get(item.source_uuid)) : null;
    let browser = byId.get(item.source_uuid);
    if (used.has(browser.uuid)) {
      browser = structuredClone(browser);
      browser.uuid = uuidFn();
      browser.name = `Камера слота ${i + 1}`;
      d.sources.push(browser);
      byId.set(browser.uuid, browser);
    }
    used.add(browser.uuid);
    item.source_uuid = browser.uuid;
    item.name = browser.name;
    const { geometry, settings } = cameraInput(p, frame, vdoOptions, fullSource);
    Object.assign(browser.settings, settings);
    const slot = String(i + 1).padStart(2, '0');
    names.set(browser.name, `CAM ${slot} | ${p.team} | ${p.nick}`);
    fitItem(item,geometry.x,geometry.y,geometry.width,geometry.height);
    item.rot=geometry.rotation;
    if (fullSource) item.bounds_type = 1; // OBS_BOUNDS_STRETCH

    if (cardSource) {
      // The player card sits right under the camera: it is seen whenever
      // VDO.Ninja has no video (not connected yet, or dropped).
      const { x, y, width, height } = mlbb ? MLBB_PORTRAIT_RECT : { x: 0, y: 0, width: 1920, height: 1080 };
      Object.assign(cardSource, {
        uuid: uuidFn(), name: `CARD ${slot} | ${p.team} | ${p.nick}`,
        settings: { url: mlbb || p.customPortrait ? mlbbPortraitUrl(p,cardBase) :
          readyCard(cardDocs, cardKey(p.team, p.nick)) || cardUrl(p, cardBase), width, height },
        muted: true
      });
      d.sources.push(cardSource);
      byId.set(cardSource.uuid, cardSource);
      const cardItem = {
        ...structuredClone(item), name: cardSource.name,
        source_uuid: cardSource.uuid, visible: true,
        id: Math.max(...scene.settings.items.map(it => Number(it.id) || 0)) + 1
      };
      if (mlbb) cardItem.locked = false;
      fitItem(cardItem,x,y,width,height);
      scene.settings.items.splice(scene.settings.items.indexOf(item), 0, cardItem);
    }
  });

  const matrix = byName.get('Матрица');
  if (matrix?.id !== 'scene' || !Array.isArray(matrix.settings?.items)) {
    throw new Error('В шаблоне отсутствует сцена «Матрица».');
  }
  for (const item of matrix.settings.items) {
    const scene = byId.get(item.source_uuid);
    const slot = /^Игрок (\d+)$/.exec(scene?.name || '');
    if (!slot) continue;
    const index = Number(slot[1]) - 1;
    if (index >= 0 && index < 8) {
      fitItem(item, (index % 4) * 480,
        Math.floor(index / 4) * 270, 480, 270);
    }
    if (index === 8 || index === 9) {
      fitItem(item, (index - 8) * 960, 540, 960, 540);
    }
  }

  if (mlbb) {
    const camera = d.sources.find(source=>used.has(source.uuid));
    const backdrop = { ...structuredClone(camera), uuid: uuidFn(), name: MLBB_BACKDROP_NAME, muted: true,
      settings: { url: new URL('/assets/mlbb/background.html',cardBase).href, width:1920, height:1080,
        shutdown:false, restart_when_active:false } };
    for (const scene of d.sources.filter(source=>source.id==='scene')) {
      const {items}=scene.settings;
      if (!Array.isArray(items) || !items.length) continue;
      const item = { ...structuredClone(items[0]), source_uuid:backdrop.uuid, name:backdrop.name,
        id:Math.max(...items.map(row=>Number(row.id)||0))+1, visible:true, locked:false };
      fitItem(item);
      items.unshift(item);
    }
    d.sources.push(backdrop);
    const referenced = new Set(d.sources.filter(source=>source.id==='scene')
      .flatMap(scene=>scene.settings.items.map(item=>item.source_uuid)));
    d.sources = d.sources.filter(source=>source.id==='scene' || referenced.has(source.uuid));
    d.name = `MLBB · ${a.name} vs ${b.name}`;
  }

  if (operatorScenes) {
    // Both operators switch visibility on their own copy of the scene items.
    // Use the same player scenes as the matrix, with fullscreen transforms.
    for (const name of ['ATEM', 'REPLAY']) {
      const scene = structuredClone(matrix);
      scene.name = name;
      scene.uuid = uuidFn();
      scene.settings.items = scene.settings.items.filter(item =>
        /^Игрок (?:[1-9]|10)$/.test(byId.get(item.source_uuid)?.name));
      for (const item of scene.settings.items) {
        fitItem(item);
        item.visible = item.name === 'Игрок 1';
      }
      d.sources.push(scene);
      d.scene_order.push({ name });
    }
  }

  const uuidMap = new Map(d.sources.map(s => [s.uuid, uuidFn()]));
  function remap(value) {
    if (Array.isArray(value)) return value.map(remap);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value)
        .map(([k, v]) => [k, remap(v)]));
    }
    return typeof value === 'string' ?
      uuidMap.get(value) || names.get(value) || value : value;
  }
  if (!mlbb) d.name = `${a.name} vs ${b.name}`;
  d.resolution = { x: 1920, y: 1080 };
  return remap(d);
}

export const MAP_POOL = [
  'Ancient', 'Anubis', 'Cache', 'Dust2', 'Inferno', 'Mirage', 'Nuke'
];
export const VETO_RULES = {
  BO1: ['ban', 'ban', 'ban', 'ban', 'ban', 'ban'],
  BO2: ['ban', 'ban', 'ban', 'ban', 'ban', 'pick'],
  BO3: ['ban', 'ban', 'pick', 'pick', 'ban', 'ban'],
  BO5: ['ban', 'ban', 'pick', 'pick', 'pick', 'pick']
};

export function validateVeto(actions, format, first) {
  if (!Object.hasOwn(VETO_RULES, format) ||
      ![0, 1].includes(first) ||
      !Array.isArray(actions) || actions.length > 6) {
    throw new Error('Некорректное вето.');
  }
  const used = new Set();
  for (const [i, action] of actions.entries()) {
    if (!MAP_POOL.includes(action.map) || used.has(action.map) ||
        action.type !== VETO_RULES[format][i] ||
        action.team !== (first + i) % 2 ||
        (action.type === 'pick' &&
          !['CT', 'T'].includes(action.side))) {
      throw new Error('Нарушен порядок вето.');
    }
    used.add(action.map);
  }
  return MAP_POOL.filter(map => !used.has(map));
}
export function appendVeto(actions, format, first, map, side) {
  const available = validateVeto(actions, format, first);
  const type = VETO_RULES[format][actions.length];
  if (!type || !available.includes(map)) {
    throw new Error('Эта карта уже выбрана или вето завершено.');
  }
  const result = [...actions, {
    map, type, team: (first + actions.length) % 2,
    ...(type === 'pick' ? { side } : {})
  }];
  validateVeto(result, format, first);
  return result;
}
export function vetoText(teams, actions, format = 'BO3', first = 0) {
  const remaining = validateVeto(actions, format, first);
  if (teams.length !== 2 || !teams.every(t => line(t)) ||
      teams[0] === teams[1]) {
    throw new Error('Для вето нужны две разные команды.');
  }
  const lines = actions.map(action => action.type === 'ban' ?
    `${line(teams[action.team])} removed ${action.map}` :
    `${line(teams[action.team])} pick ${action.map} (${line(teams[1 - action.team])} ${action.side})`);
  if (actions.length === 6) lines.push(`${remaining[0]} was left over`);
  if (lines.length) lines.unshift(teams.map(line).join(' vs '), '');
  return lines.join('\n');
}
