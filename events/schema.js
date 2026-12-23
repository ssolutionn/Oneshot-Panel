// The event manifest (docs/ARCHITECTURE.md §4): everything that differs from one
// tournament to the next, as data. Pure functions, no DOM and no I/O, so the
// panel, the build scripts and the tests all read an event the same way.
//
// validateEvent() is strict on purpose: an unknown field, a bad colour or a path
// that leaves the event's folder is an error in words, found when the event is
// loaded, not a broken broadcast. The manifest holds NO secrets (FACEIT key,
// RCON password, tokens): those stay in the server's environment.
import { LAN_LIMITS, LAN_SEATS, MAP_POOL, personKey } from '../core.js';
import { TIMERS } from '../veto-room.js';

export const EVENT_VERSION = 1;
export const KINDS = ['sheets', 'manual', 'faceit'];
export const FORMATS = ['BO1', 'BO2', 'BO3', 'BO5'];
export const FRAMES = ['inner43', 'full43', 'wide', 'square'];
export const COLOR_KEYS = ['accent', 'deep', 'black', 'ink', 'muted', 'ban', 'pick', 'decider', 'ct', 't'];

// The panel's tabs, in their order on the page. `default` is what an event gets
// when it does not say. teams/matches/seats/settings are the event's own data,
// edited on the panel (a LAN without sheets); cameras is «Эфир» there.
export const MODULES = [
  { id: 'teams', label: 'Команды', default: false },
  { id: 'matches', label: 'Матчи', default: false },
  { id: 'cameras', label: 'Подготовка', default: true },
  { id: 'veto', label: 'Вето', default: true },
  { id: 'lobby', label: 'Лобби', default: false },
  { id: 'server', label: 'Сервер', default: false },
  { id: 'seats', label: 'Компы', default: false },
  { id: 'obs', label: 'OBS', default: true },
  { id: 'bookmakers', label: 'Букмекеры', default: false },
  { id: 'settings', label: 'Событие', default: false }
];

// The look an event has when it brings none of its own (the CyberClash look,
// which is what the cards, the overlay and the veto page use today).
export const DEFAULT_BRAND = Object.freeze({
  accent: '#00d3ef', deep: '#043746', black: '#031b24', ink: '#ffffff', muted: '#9fc6cf',
  ban: '#ed1637', pick: '#2fbf71', decider: '#f2c14e', ct: '#7fb2f0', t: '#f0a95e'
});

const TOP = ['v', 'slug', 'name', 'short', 'kind', 'language', 'brand', 'modules', 'source', 'schedule', 'rosterAsset', 'portraitCatalog', 'nameplatesAsset', 'seating', 'veto', 'cameras', 'lobby', 'bookmakers', 'operators'];
const SLUG = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
const HEX = /^#[0-9a-f]{6}$/i;
const SHEET_ID = /^[\w-]{20,100}$/;
const GID = /^\d{1,12}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
const ASSET = /\.(png|jpe?g|webp|svg|woff2?|ttf)$/i;

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max && !/[\r\n\t\x00-\x1f]/.test(value);

// A file of the event: under assets/ (the files of today) or under its own folder.
export function assetPathValid(path, slug) {
  if (typeof path !== 'string' || path.length > 200 || !ASSET.test(path)) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('//') || /^[a-z]+:/i.test(path)) return false;
  const parts = path.split('/');
  if (parts.some(part => part === '' || part === '.' || part === '..' || part.startsWith('.'))) return false;
  return parts[0] === 'assets' || (parts[0] === 'events' && parts[1] === slug);
}

// Returns { event, errors }: the event with every default filled in (when there
// are no errors), and what is wrong in plain words (when there are).
export function validateEvent(value) {
  const errors = [];
  const bad = (where, message) => errors.push(`${where}: ${message}`);
  if (!isObject(value)) return { event: null, errors: ['Событие должно быть объектом.'] };
  for (const key of Object.keys(value)) if (!TOP.includes(key)) bad(key, 'неизвестное поле');
  if (value.v !== undefined && value.v !== EVENT_VERSION) bad('v', `версия ${value.v} не поддерживается (нужна ${EVENT_VERSION})`);
  if (!SLUG.test(value.slug || '')) bad('slug', 'латиница, цифры и дефис, 3–32 знака, без дефиса по краям');
  if (!text(value.name, 60)) bad('name', 'название до 60 символов, без переводов строк');
  if (value.short !== undefined && !text(value.short, 12)) bad('short', 'до 12 символов');
  if (!KINDS.includes(value.kind)) bad('kind', `одно из: ${KINDS.join(', ')}`);
  if (value.language !== undefined && !['ru', 'en'].includes(value.language)) bad('language', 'ru или en');

  const brand = value.brand ?? {};
  if (!isObject(brand)) bad('brand', 'должен быть объектом');
  else {
    for (const key of Object.keys(brand)) if (!['logo', 'mark', 'backdrop', 'font', 'colors'].includes(key)) bad(`brand.${key}`, 'неизвестное поле');
    for (const key of ['logo', 'mark', 'backdrop']) {
      if (brand[key] !== undefined && !assetPathValid(brand[key], value.slug)) bad(`brand.${key}`, 'путь к файлу внутри assets/ или events/<slug>/, png/jpg/webp/svg');
    }
    if (brand.font !== undefined) {
      if (!isObject(brand.font)) bad('brand.font', 'должен быть объектом {display, text}');
      else {
        for (const key of Object.keys(brand.font)) if (!['display', 'text'].includes(key)) bad(`brand.font.${key}`, 'неизвестное поле');
        if (brand.font.display !== undefined && !(brand.font.display === 'system' || assetPathValid(brand.font.display, value.slug))) bad('brand.font.display', 'файл шрифта (woff2/ttf) или system');
        if (brand.font.text !== undefined && brand.font.text !== 'system' && !assetPathValid(brand.font.text, value.slug)) bad('brand.font.text', 'файл шрифта (woff2/ttf) или system');
      }
    }
    if (brand.colors !== undefined) {
      if (!isObject(brand.colors)) bad('brand.colors', 'должен быть объектом');
      else for (const [key, color] of Object.entries(brand.colors)) {
        if (!COLOR_KEYS.includes(key)) bad(`brand.colors.${key}`, `неизвестный цвет (есть: ${COLOR_KEYS.join(', ')})`);
        else if (typeof color !== 'string' || !HEX.test(color)) bad(`brand.colors.${key}`, 'нужен цвет вида #rrggbb');
      }
    }
  }

  const modules = value.modules ?? {};
  if (!isObject(modules)) bad('modules', 'должен быть объектом');
  else for (const [key, on] of Object.entries(modules)) {
    if (!MODULES.some(m => m.id === key)) bad(`modules.${key}`, `неизвестный модуль (есть: ${MODULES.map(m => m.id).join(', ')})`);
    else if (typeof on !== 'boolean') bad(`modules.${key}`, 'true или false');
  }

  const source = value.source;
  if (value.kind === 'sheets') {
    if (!isObject(source) || source.type !== 'sheets') bad('source', 'для kind=sheets нужен source {type:"sheets", roster, schedule?}');
    else {
      for (const key of Object.keys(source)) if (!['type', 'roster', 'schedule'].includes(key)) bad(`source.${key}`, 'неизвестное поле');
      if (!isObject(source.roster) || !SHEET_ID.test(source.roster.id || '') || !GID.test(source.roster.gid || '')) bad('source.roster', 'нужны id таблицы и числовой gid листа');
      if (source.schedule !== undefined) {
        const s = source.schedule;
        if (!isObject(s) || !SHEET_ID.test(s.id || '') || !GID.test(s.gid || '') || (s.playoffsGid !== undefined && !GID.test(s.playoffsGid))) bad('source.schedule', 'id таблицы, числовой gid и, если есть, playoffsGid');
      }
    }
  } else if (value.kind === 'manual') {
    if (source !== undefined && !(isObject(source) && source.type === 'manual' && Object.keys(source).length === 1)) bad('source', 'для kind=manual источник не нужен (или {type:"manual"})');
  } else if (value.kind === 'faceit') {
    if (source !== undefined && !(isObject(source) && source.type === 'faceit' && Object.keys(source).length === 1)) bad('source', 'для kind=faceit источник не нужен (или {type:"faceit"})');
  }

  const schedule = value.schedule ?? [];
  if (value.schedule !== undefined) {
    if (value.kind !== 'manual' || !Array.isArray(schedule) || schedule.length > LAN_LIMITS.matches) {
      bad('schedule', `список до ${LAN_LIMITS.matches} матчей для kind=manual`);
    } else {
      const ids = new Set(), teams = new Set();
      schedule.forEach((match, index) => {
        const where = `schedule.${index + 1}`;
        if (!isObject(match)) return bad(where, 'нужен объект матча');
        for (const key of Object.keys(match)) {
          if (!['id', 'time', 'stage', 'team1', 'team2'].includes(key)) bad(`${where}.${key}`, 'неизвестное поле');
        }
        if (typeof match.id !== 'string' || !/^[a-z0-9]{1,16}$/.test(match.id) || ids.has(match.id)) bad(`${where}.id`, 'уникальный ID из 1–16 строчных букв или цифр');
        ids.add(match.id);
        if (typeof match.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(match.time)) bad(`${where}.time`, 'время в формате ЧЧ:ММ');
        if (!text(match.stage, 100)) bad(`${where}.stage`, 'подпись матча до 100 символов');
        const names = [match.team1, match.team2];
        if (!names.every(name => name === '' || text(name, 60)) ||
            (match.team1 && personKey(match.team1) === personKey(match.team2))) {
          bad(`${where}.teams`, 'разные команды до 60 символов или пустые строки для неопределённых участников');
        } else {
          names.filter(Boolean).forEach(name => teams.add(personKey(name)));
        }
      });
      if (teams.size > LAN_LIMITS.teams) bad('schedule', `не больше ${LAN_LIMITS.teams} команд`);
    }
  }

  for (const asset of ['rosterAsset', 'portraitCatalog', 'nameplatesAsset']) {
    if (value[asset] === undefined) continue;
    const root = `assets/events/${value.slug}/`;
    const format = asset === 'nameplatesAsset' ? /^[a-z0-9-]{1,60}\.zip$/ : /^[a-z0-9-]{1,60}\.json$/;
    if (value.kind !== 'manual' || typeof value[asset] !== 'string' || !value[asset].startsWith(root) ||
        !format.test(value[asset].slice(root.length))) {
      bad(asset, `файл ${asset === 'nameplatesAsset' ? 'ZIP' : 'JSON'} внутри ${root} для kind=manual`);
    }
  }

  if (value.seating !== undefined) {
    if (value.kind !== 'manual' || !Array.isArray(value.seating) || !value.seating.length) {
      bad('seating', 'список залов для kind=manual');
    } else {
      const groups = new Set(), pcs = new Set();
      for (const [i, hall] of value.seating.entries()) {
        const path = `seating.${i + 1}`;
        if (!isObject(hall) || !text(hall.name, 60) || !Array.isArray(hall.groups) || !hall.groups.length ||
            Object.keys(hall).some(key => !['name', 'groups'].includes(key))) {
          bad(path, 'название зала и список рядов');
          continue;
        }
        for (const [j, group] of hall.groups.entries()) {
          const field = `${path}.groups.${j + 1}`;
          if (!isObject(group) || !Number.isSafeInteger(group.broadcast) || group.broadcast < 1 ||
              !['A', 'B'].includes(group.side) || !Number.isSafeInteger(group.firstPc) || group.firstPc < 1 ||
              !Number.isSafeInteger(group.firstPc + LAN_SEATS - 1) ||
              (group.reversed !== undefined && typeof group.reversed !== 'boolean') ||
              Object.keys(group).some(key => !['broadcast', 'side', 'firstPc', 'reversed'].includes(key))) {
            bad(field, 'номер трансляции, сторона, нижний номер ПК и необязательный обратный порядок');
            continue;
          }
          const key = `${group.broadcast}/${group.side}`;
          if (groups.has(key)) bad(field, 'этот ряд эфира уже задан');
          groups.add(key);
          for (let n = 0; n < LAN_SEATS; n++) {
            const pc = group.firstPc + n;
            if (pcs.has(pc)) bad(field, `ПК ${pc} указан дважды`);
            pcs.add(pc);
          }
        }
      }
      for (const row of groups) {
        const [broadcast, side] = row.split('/');
        if (!groups.has(`${broadcast}/${side === 'A' ? 'B' : 'A'}`)) bad('seating', `для эфира ${broadcast} нужны обе стороны`);
      }
    }
  }

  const veto = value.veto ?? {};
  if (!isObject(veto)) bad('veto', 'должен быть объектом');
  else {
    for (const key of Object.keys(veto)) if (!['pool', 'format', 'timerMinutes', 'tournament'].includes(key)) bad(`veto.${key}`, 'неизвестное поле');
    if (veto.pool !== undefined && !(Array.isArray(veto.pool) && veto.pool.length === 7 && new Set(veto.pool).size === 7 && veto.pool.every(map => MAP_POOL.includes(map)))) bad('veto.pool', `ровно 7 разных карт из: ${MAP_POOL.join(', ')}`);
    if (veto.format !== undefined && !FORMATS.includes(veto.format)) bad('veto.format', FORMATS.join(', '));
    if (veto.timerMinutes !== undefined && !TIMERS.includes(veto.timerMinutes)) bad('veto.timerMinutes', `одно из: ${TIMERS.join(', ')}`);
    if (veto.tournament !== undefined && !text(veto.tournament, 60)) bad('veto.tournament', 'до 60 символов');
  }

  const cameras = value.cameras ?? {};
  if (!isObject(cameras)) bad('cameras', 'должен быть объектом');
  else {
    for (const key of Object.keys(cameras)) if (!['frame', 'room', 'rowRooms', 'broadcastRooms', 'lanOnlyBroadcasts'].includes(key)) bad(`cameras.${key}`, 'неизвестное поле');
    if (cameras.frame !== undefined && !FRAMES.includes(cameras.frame)) bad('cameras.frame', FRAMES.join(', '));
    if (cameras.room !== undefined && (value.kind !== 'manual' || !value.seating?.length ||
        typeof cameras.room !== 'string' || !/^[a-z0-9]{2,12}$/.test(cameras.room))) {
      bad('cameras.room', 'публичный префикс 2–12 символов для ЛАН с рассадкой');
    }
    if (cameras.rowRooms !== undefined && (!cameras.room || cameras.rowRooms !== 'numbered' ||
        !Array.isArray(value.seating) || value.seating.some(hall => hall?.groups?.some(group =>
          Number.isSafeInteger(group?.firstPc) && (group.firstPc - 1) % LAN_SEATS !== 0)))) {
      bad('cameras.rowRooms', 'numbered: каждому ряду из пяти ПК свой номер комнаты');
    }
    if (cameras.broadcastRooms !== undefined && (cameras.broadcastRooms !== true || !cameras.room || !value.seating?.length)) {
      bad('cameras.broadcastRooms', 'true: одна общая комната для каждой трансляции');
    }
    if (cameras.lanOnlyBroadcasts !== undefined) {
      const broadcasts = new Set(Array.isArray(value.seating) ?
        value.seating.flatMap(hall => Array.isArray(hall?.groups) ? hall.groups.map(group => group?.broadcast) : []) : []);
      if (!cameras.room || !Array.isArray(cameras.lanOnlyBroadcasts) ||
          new Set(cameras.lanOnlyBroadcasts).size !== cameras.lanOnlyBroadcasts.length ||
          cameras.lanOnlyBroadcasts.some(n => !Number.isSafeInteger(n) || !broadcasts.has(n))) {
        bad('cameras.lanOnlyBroadcasts', 'номера трансляций из рассадки для общей комнаты');
      }
    }
  }

  for (const key of ['lobby', 'bookmakers']) {
    const part = value[key];
    if (part === undefined) continue;
    if (!isObject(part)) bad(key, 'должен быть объектом');
    else if (key === 'lobby' && Object.keys(part).some(k => k !== 'faceit')) bad('lobby', 'только поле faceit');
    else if (key === 'lobby' && part.faceit !== undefined && typeof part.faceit !== 'boolean') bad('lobby.faceit', 'true или false');
    else if (key === 'bookmakers') {
      if (Object.keys(part).some(k => k !== 'match')) bad('bookmakers', 'только поле match');
      else if (part.match !== undefined && !(Array.isArray(part.match) && part.match.length <= 10 && part.match.every(s => text(s, 60)))) bad('bookmakers.match', 'список строк до 60 символов, не больше 10');
    }
  }

  if (value.operators !== undefined && !(Array.isArray(value.operators) && value.operators.length <= 50 && value.operators.every(e => typeof e === 'string' && EMAIL.test(e)))) bad('operators', 'список e-mail, не больше 50');

  if (errors.length) return { event: null, errors };
  const slug = value.slug;
  return {
    errors,
    event: {
      v: EVENT_VERSION, slug, name: value.name, short: value.short ?? value.name.slice(0, 12), kind: value.kind, language: value.language ?? 'ru',
      brand: {
        ...(brand.logo ? { logo: brand.logo } : {}), ...(brand.mark ? { mark: brand.mark } : {}), ...(brand.backdrop ? { backdrop: brand.backdrop } : {}),
        font: { display: brand.font?.display ?? 'system', text: brand.font?.text ?? 'system' },
        colors: Object.fromEntries(COLOR_KEYS.map(key => [key, (brand.colors?.[key] ?? DEFAULT_BRAND[key]).toLowerCase()]))
      },
      modules: Object.fromEntries(MODULES.map(m => [m.id, modules[m.id] ?? m.default])),
      source: value.kind === 'sheets' ? source : { type: value.kind },
      schedule,
      ...(value.rosterAsset ? { rosterAsset: value.rosterAsset } : {}),
      ...(value.portraitCatalog ? { portraitCatalog: value.portraitCatalog } : {}),
      ...(value.nameplatesAsset ? { nameplatesAsset: value.nameplatesAsset } : {}),
      ...(value.seating ? { seating: value.seating } : {}),
      veto: { pool: veto.pool ?? [...MAP_POOL], format: veto.format ?? 'BO3', timerMinutes: veto.timerMinutes ?? 5, tournament: veto.tournament ?? value.name },
      cameras: { frame: cameras.frame ?? 'inner43', ...(cameras.room ? { room: cameras.room } : {}),
        ...(cameras.rowRooms ? { rowRooms: cameras.rowRooms } : {}),
        ...(cameras.broadcastRooms ? { broadcastRooms: true } : {}),
        ...(cameras.lanOnlyBroadcasts?.length ? { lanOnlyBroadcasts: cameras.lanOnlyBroadcasts } : {}) },
      lobby: { faceit: value.lobby?.faceit ?? false },
      bookmakers: { match: value.bookmakers?.match ?? [] },
      operators: value.operators ?? []
    }
  };
}

// Like validateEvent, but throws one error holding every problem.
export function loadEvent(value) {
  const { event, errors } = validateEvent(value);
  if (!event) throw new Error('Событие не прошло проверку:\n' + errors.map(e => ' · ' + e).join('\n'));
  return event;
}

// The panel's tabs for an event, in their fixed order.
export const enabledModules = event => MODULES.filter(m => event.modules[m.id]).map(m => m.id);

// WCAG contrast of two #rrggbb colours (4.5 is the bar for body text).
export function contrast(a, b) {
  const light = hex => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// Warnings (not errors) about a brand that would be hard to read on air.
export function brandWarnings(event) {
  const c = event.brand.colors, warnings = [];
  for (const [fg, bg, min] of [['ink', 'black', 4.5], ['ink', 'deep', 4.5], ['muted', 'black', 4.5], ['accent', 'black', 3], ['ban', 'black', 3], ['pick', 'black', 3], ['decider', 'black', 3]]) {
    const ratio = contrast(c[fg], c[bg]);
    if (ratio < min) warnings.push(`${fg} на ${bg}: контраст ${ratio.toFixed(1)}, нужен ≥ ${min}`);
  }
  if (c.ban.toLowerCase() === c.pick.toLowerCase()) warnings.push('ban и pick совпадают: бан и пик не различить');
  return warnings;
}
