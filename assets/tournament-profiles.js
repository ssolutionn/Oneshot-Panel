import { CC3, DEFAULT_SOURCE, SEASON3_SOURCE, WOMENS_CS2_NAME, MLBB_SOURCE, cardKey, personKey } from '../core.js';

const ID = /^[\w-]{20,100}$/;
const GID = /^\d{1,12}$/;
const GAMES = ['cs2', 'mlbb', 'dota2'];
const CATALOG = 'oneshot-tournaments-v1';
export const BUILTIN_TOURNAMENTS = {
  cs2: [
    CC3,
    { name: WOMENS_CS2_NAME, season: '1', id: SEASON3_SOURCE.id },
    { name: 'CyberClash Season 2', season: '2', id: DEFAULT_SOURCE.id },
    { name: 'Трудовые резервы · CS2', id: 'trudovye-rezervy-cs2', slug: 'trudovye-rezervy-cs2' }
  ],
  mlbb: [{ name: 'Women’s CyberClash MLBB', id: MLBB_SOURCE.id }],
  dota2: [
    { name: 'Dota 2 · ручной турнир', id: 'manual' },
    { name: 'Трудовые резервы · Dota 2', id: 'trudovye-rezervy-dota2', slug: 'trudovye-rezervy-dota2' }
  ]
};

function googleId(value, host, path) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname === host && !url.username && !url.password) {
      const id = path.exec(url.pathname)?.[1];
      if (ID.test(id || '')) return { id, url };
    }
  } catch { /* Invalid URL. */ }
  return null;
}

export function driveFolderId(value) {
  return googleId(value, 'drive.google.com', /^\/drive\/(?:u\/\d+\/)?folders\/([^/]+)\/?$/)?.id || '';
}

export function sheetTab(value) {
  const found = googleId(value, 'docs.google.com', /^\/spreadsheets\/d\/([^/]+)(?:\/|$)/);
  const gid = found?.url.searchParams.get('gid') || new URLSearchParams(found?.url.hash.slice(1)).get('gid') || '';
  return found && GID.test(gid) ? { id: found.id, gid } : null;
}

export function tournamentProfile(game, search) {
  const params = new URLSearchParams(search);
  const id = params.get('event') || '';
  if (game === 'cs2' && (id === CC3.slug || id === CC3.id || (!id && !params.has('season') && !params.has('event')))) return CC3;
  const gid = params.get('roster') || '';
  if (!GAMES.includes(game) || !ID.test(id) || !GID.test(gid) || BUILTIN_TOURNAMENTS[game].some(event => event.id === id)) return null;
  const name = (params.get('name') || '').trim().slice(0, 80);
  if (!name) return null;
  const tab = key => GID.test(params.get(key) || '') ? params.get(key) : '';
  const folder = params.get('drive') || '';
  return { id, gid, game, name,
    scheduleGid: tab('schedule'), playoffsGid: tab('playoffs'), assetsGid: tab('assets'),
    drive: ID.test(folder) ? folder : '', blocks: params.get('format') === 'blocks' };
}

export function tournamentUrl(game, event, origin = location.origin) {
  const url = new URL('/', origin);
  url.searchParams.set('game',game);
  if (event.id === CC3.id) url.searchParams.set('event', CC3.slug);
  else if (event.gid) {
    for (const [key, value] of Object.entries({ event:event.id, roster:event.gid, name:event.name,
      schedule:event.scheduleGid, playoffs:event.playoffsGid, assets:event.assetsGid, drive:event.drive,
      format:event.blocks ? 'blocks' : '' })) {
      if (value) url.searchParams.set(key, value);
    }
  } else if (event.slug) url.searchParams.set('event', event.slug);
  else if (event.season) url.searchParams.set('season', event.season);
  return url;
}

export function savedTournaments(game, storage = localStorage) {
  try {
    const events = JSON.parse(storage.getItem(CATALOG))?.[game];
    return Array.isArray(events) ? events.filter(row => row?.game === game && row.id !== CC3.id && ID.test(row.id || '') && GID.test(row.gid || '')) : [];
  } catch { return []; }
}

export function saveTournament(profile, storage = localStorage) {
  try {
    const catalog = Object.fromEntries(GAMES.map(game => [game, savedTournaments(game,storage)]));
    catalog[profile.game] = [...catalog[profile.game].filter(row => row.id !== profile.id), profile];
    storage.setItem(CATALOG, JSON.stringify(catalog));
    return true;
  } catch { return false; }
}

export function driveImageId(value) {
  return googleId(value,'drive.google.com',/^\/file\/d\/([^/]+)(?:\/|$)/)?.id || '';
}

export function tournamentAssets(rows) {
  const logos = Object.create(null), portraits = Object.create(null);
  for (const [team, nick, file] of rows) {
    const id = driveImageId(file);
    if (!team || !id) continue;
    if (nick) portraits[cardKey(team,nick)] = id;
    else logos[personKey(team)] = 'https://lh3.googleusercontent.com/d/' + id;
  }
  return { logos, portraits };
}
