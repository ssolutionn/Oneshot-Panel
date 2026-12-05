import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { eventScript } from '../events/event-script.js';
import {
  validateEvent, loadEvent, enabledModules, assetPathValid, contrast, brandWarnings,
  MODULES, COLOR_KEYS, DEFAULT_BRAND, EVENT_VERSION
} from '../events/schema.js';
import { DEFAULT_SOURCE, MAP_POOL, CAMERA_FRAMES, DEFAULT_CAMERA_LAYOUT_FRAME, lanSeatLinks, venueCameraRows } from '../core.js';
import { TIMERS } from '../veto-room.js';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));
const cyberclash = () => json('events/cyberclash/event.json');

test('the main panel resolves each game before paint without changing a dedicated event', () => {
  function open(manifest, game) {
    const dataset = {}, window = {};
    runInNewContext(eventScript(manifest), {
      document: { documentElement: { dataset } }, window, URLSearchParams, location: { search: `?game=${game}` }
    });
    return { dataset, event: window.oneshotEvent };
  }
  assert.deepEqual(open(cyberclash(), 'unknown').dataset, { game: 'cs2', kind: 'sheets', event: 'cyberclash' });
  const mlbb = open(cyberclash(), 'mlbb');
  assert.equal(mlbb.event.kind, 'sheets');
  assert.equal(mlbb.event.modules.veto, false);
  const dota = open(cyberclash(), 'dota2');
  assert.deepEqual(dota.dataset, { game: 'dota2', kind: 'manual', event: 'dota2' });
  assert.deepEqual(enabledModules(dota.event), ['teams', 'matches', 'cameras', 'seats', 'obs', 'settings']);
  assert.deepEqual(open(json('events/reu/event.json'), 'dota2').dataset, { kind: 'manual', event: 'reu' });
});

test('Labor Reserves appear as separate Dota and CS2 events on the shared panel', () => {
  const main = cyberclash();
  for (const [game, slug, count, teamPrefix] of [
    ['dota2', 'trudovye-rezervy-dota2', 8, 'dt'],
    ['cs2', 'trudovye-rezervy-cs2', 12, 'ct']
  ]) {
    const manifest = json(`events/${slug}/event.json`);
    const event = loadEvent(manifest);
    const dataset = {}, window = {};
    runInNewContext(eventScript(main), { document: { documentElement: { dataset } }, window,
      URLSearchParams, location: { search: `?game=${game}&event=${slug}` } });
    assert.deepEqual(dataset, { game, kind: 'manual', event: slug });
    assert.equal(window.oneshotEvent.schedule.length, count);
    assert.equal(event.modules.veto, false);
    assert.equal(event.modules.server, false);
    const roster = json(manifest.rosterAsset);
    assert.ok(roster.lan.teams.length > 0);
    assert.ok(roster.lan.teams.every(team => team.id.startsWith(teamPrefix)));
    const links = lanSeatLinks({ prefix: event.cameras.room }, venueCameraRows(event));
    assert.equal(new Set(links.map(link => link.id)).size, 30);
    assert.equal(links.find(link => link.pc === 4).push, 'https://vdo.ninja/?room=1row&id=4pc');
  }
});

test('the CyberClash manifest is valid and every default is filled in', () => {
  const { event, errors } = validateEvent(cyberclash());
  assert.deepEqual(errors, []);
  assert.equal(event.v, EVENT_VERSION);
  assert.deepEqual(enabledModules(event), ['cameras', 'veto', 'lobby', 'obs', 'bookmakers']);
  assert.deepEqual(brandWarnings(event), []);
  // A bare event gets every default.
  const bare = loadEvent({ slug: 'bare', name: 'Bare', kind: 'manual' });
  assert.deepEqual(enabledModules(bare), ['cameras', 'veto', 'obs']);
  assert.deepEqual(bare.brand.colors, Object.fromEntries(COLOR_KEYS.map(key => [key, DEFAULT_BRAND[key]])));
  assert.deepEqual([bare.veto.format, bare.veto.timerMinutes, bare.veto.tournament, bare.cameras.frame, bare.language, bare.short], ['BO3', 5, 'Bare', 'inner43', 'ru', 'Bare']);
  assert.deepEqual(bare.source, { type: 'manual' });
});

test('only the event with a LAN schedule sends the match metadata to the browser', () => {
  const manifest = json('events/trudovye-rezervy/event.json');
  const window = {}, document = { documentElement: { dataset: {} } };
  runInNewContext(eventScript(manifest), { window, document });
  const published = JSON.parse(JSON.stringify(window.oneshotEvent.schedule));
  assert.deepEqual(published, manifest.schedule);
  assert.equal(published.filter(match => match.stage.startsWith('05.12')).length, 9);
  assert.equal(published.filter(match => match.stage.startsWith('06.12')).length, 12);
  assert.ok(published.every(match => Object.keys(match).length === 5));
  assert.doesNotMatch(eventScript(json('events/reu/event.json')), /"schedule":/);
  assert.throws(() => loadEvent({ ...manifest, schedule: [{ ...manifest.schedule[0], players: [] }] }), /schedule\.1\.players/);
});

test('a bundled roster is a same-event JSON asset and is opt-in', () => {
  const manifest = json('events/trudovye-rezervy/event.json');
  const asset = 'assets/events/trudovye-rezervy/rosters-2026.json';
  const window = {}, document = { documentElement: { dataset: {} } };
  runInNewContext(eventScript({ ...manifest, rosterAsset: asset }), { window, document });
  assert.equal(window.oneshotEvent.rosterAsset, asset);
  assert.doesNotMatch(eventScript(json('events/reu/event.json')), /rosterAsset/);
  for (const unsafe of ['https://example.com/rosters.json', 'assets/events/reu/rosters.json', 'assets/events/trudovye-rezervy/../rosters.json']) {
    assert.throws(() => loadEvent({ ...manifest, rosterAsset: unsafe }), /rosterAsset/);
  }
});

test('Labor Reserves seating maps every PC to a single hall, broadcast and side', () => {
  const manifest = json('events/trudovye-rezervy/event.json');
  const event = loadEvent(manifest);
  assert.deepEqual(event.seating.map(hall => hall.name), ['Киберзона', 'VR-зона']);
  assert.deepEqual(event.seating.map(hall => hall.groups.map(row => [row.firstPc, row.broadcast, row.side])),
    [[[1, 1, 'A'], [6, 2, 'A'], [11, 3, 'A'], [16, 1, 'B']], [[21, 3, 'B'], [26, 2, 'B']]]);
  const window = {}, document = { documentElement: { dataset: {} } };
  runInNewContext(eventScript(manifest), { window, document });
  assert.deepEqual(JSON.parse(JSON.stringify(window.oneshotEvent.seating)), event.seating);
  assert.equal(window.oneshotEvent.cameras.room, 'trurez');
  assert.equal(window.oneshotEvent.cameras.rowRooms, 'numbered');
  assert.equal(window.oneshotEvent.portraitCatalog, manifest.portraitCatalog);
  assert.throws(() => loadEvent({ ...manifest, seating: undefined }), /cameras\.room/);
  assert.doesNotMatch(eventScript(json('events/reu/event.json')), /"seating":/);
  const overlapping = structuredClone(manifest);
  overlapping.seating[1].groups[0].firstPc = 20;
  assert.throws(() => loadEvent(overlapping), /ПК 20 указан дважды/);
  const missingSide = structuredClone(manifest);
  missingSide.seating[1].groups.pop();
  assert.throws(() => loadEvent(missingSide), /для эфира 2 нужны обе стороны/);
});

test('Labor Reserves publishes the roster portraits and every catalog entry points to a file', () => {
  const manifest = json('events/trudovye-rezervy/event.json');
  const roster = json(manifest.rosterAsset);
  const players = new Set(roster.lan.teams.flatMap(team => team.players.filter(p => p.nick).map(p => p.id)));
  assert.equal(players.size, 265);
  assert.equal(Object.keys(roster.assets.photos).length, 232);
  assert.ok(Object.keys(roster.assets.photos).every(id => players.has(id)));
  const entries = json(manifest.portraitCatalog);
  const directory = new URL('../' + manifest.portraitCatalog, import.meta.url);
  assert.equal(new Set(entries.map(entry => entry.file)).size, 333);
  for (const { file } of entries) {
    assert.match(file, /^lan-[a-z0-9-]+\.webp$/);
    assert.ok(fs.statSync(new URL('portraits/' + file, directory)).size > 0);
  }
});

// --- contracts: the manifest says what the code does today -----------------
test('contract: the sheets in the manifest are the ones the panel reads', () => {
  const { source } = cyberclash();
  assert.deepEqual([source.roster.id, source.roster.gid], [DEFAULT_SOURCE.id, DEFAULT_SOURCE.gid]);
  assert.deepEqual([source.schedule.id, source.schedule.gid, source.schedule.playoffsGid],
    [DEFAULT_SOURCE.scheduleId, DEFAULT_SOURCE.scheduleGid, DEFAULT_SOURCE.playoffsGid]);
});

test('contract: the manifest colours are the ones the veto page, the card and the overlay draw with', () => {
  const { brand } = loadEvent(cyberclash());
  const veto = read('veto.css'), card = read('card.css'), scene = read('assets/veto-overlay/scene.js');
  const has = (text, token, value) => assert.ok(new RegExp(`${token.replace(/[-]/g, '\\-')}:\\s*${value}\\b`, 'i').test(text), `${token} should be ${value}`);
  for (const [key, token] of [['accent', '--vt-accent'], ['black', '--vt-bg'], ['muted', '--vt-muted'], ['ban', '--vt-ban'], ['pick', '--vt-pick'], ['decider', '--vt-decider'], ['ct', '--vt-ct'], ['t', '--vt-t']])
    has(veto, token, brand.colors[key]);
  has(card, '--card-accent', brand.colors.accent);
  has(card, '--card-deep', brand.colors.deep);
  has(card, '--card-black', brand.colors.black);
  // The overlay (scene.js) still has its own constants (its «deep» is #05131d, not the card's #043746):
  // the L0 tokens of ARCHITECTURE §5 will make it read the manifest. Until then only its accent is pinned.
  assert.ok(scene.includes(`accent:'${brand.colors.accent === '#00d3ef' ? '#03dcf3' : brand.colors.accent}'`), 'overlay accent changed: update the manifest or the note');
});

test('contract: pool, timers, frame and files of the manifest exist in the code', () => {
  const event = loadEvent(cyberclash());
  assert.deepEqual(event.veto.pool, MAP_POOL);
  assert.ok(TIMERS.includes(event.veto.timerMinutes));
  assert.equal(event.cameras.frame, DEFAULT_CAMERA_LAYOUT_FRAME);
  assert.ok(Object.hasOwn(CAMERA_FRAMES, event.cameras.frame));
  for (const key of ['logo', 'backdrop']) assert.ok(fs.existsSync(new URL('../' + event.brand[key], import.meta.url)), `${key}: ${event.brand[key]}`);
  assert.ok(fs.existsSync(new URL('../' + event.brand.font.display, import.meta.url)));
});

test('contract: every module the manifest can switch on has a tab in the panel', () => {
  const html = read('index.html');
  const tabs = { teams: 'teamsNavBtn', matches: 'matchesNavBtn', cameras: 'viewPrep', veto: 'vetoNavBtn', lobby: 'viewLobby',
    server: 'serverNavBtn', seats: 'seatsNavBtn', obs: 'obsNavBtn', bookmakers: 'bookiesNavBtn', settings: 'eventNavBtn' };
  assert.deepEqual(Object.keys(tabs).sort(), MODULES.map(m => m.id).sort());
  for (const [module, id] of Object.entries(tabs)) assert.ok(html.includes(`id="${id}"`), `${module}: no #${id} in index.html`);
  // The tabs stand on the page in the order of MODULES.
  const order = MODULES.map(m => html.indexOf(`id="${tabs[m.id]}"`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('templates: LAN and blank are ready as they are; the sheets one waits for real sheet IDs', () => {
  assert.deepEqual(validateEvent(json('events/_templates/lan.json')).errors, []);
  assert.deepEqual(validateEvent(json('events/_templates/blank.json')).errors, []);
  assert.deepEqual(enabledModules(loadEvent(json('events/_templates/lan.json'))), ['teams', 'matches', 'cameras', 'veto', 'server', 'seats', 'obs', 'settings']);
  // Dota LAN shares the existing five-per-side webcam seats, but must not
  // expose the CS2-only journal or veto over the CS2 map pool.
  const dota = json('events/_templates/dota-lan.json');
  assert.deepEqual(validateEvent(dota).errors, []);
  const dotaEvent = loadEvent(dota);
  const dotaModules = enabledModules(dotaEvent);
  assert.deepEqual(dotaModules, ['teams', 'matches', 'cameras', 'seats', 'obs', 'settings']);
  assert.equal(dotaEvent.cameras.frame, 'square');
  assert.ok(!dotaModules.includes('server') && !dotaModules.includes('veto'));
  const sheets = json('events/_templates/sheets-tournament.json');
  const { errors } = validateEvent(sheets);
  assert.deepEqual(errors.map(e => e.split(':')[0]), ['source.roster', 'source.schedule']);
  sheets.source.roster = { id: 'a'.repeat(44), gid: '12' };
  sheets.source.schedule = { id: 'b'.repeat(44), gid: '34', playoffsGid: '56' };
  assert.deepEqual(validateEvent(sheets).errors, []);
});

// --- the rules ---------------------------------------------------------------
const base = () => ({ slug: 'winter-lan', name: 'Winter LAN', kind: 'manual' });
const errorsOf = change => validateEvent({ ...base(), ...change }).errors.join(' | ');

test('slug, name and kind', () => {
  for (const slug of ['', 'ab', 'Has-Upper', '-start', 'end-', 'with space', 'a'.repeat(40), 'кириллица', 'a/b', '../x'])
    assert.match(validateEvent({ ...base(), slug }).errors.join(), /slug/, slug);
  for (const slug of ['abc', 'winter-lan', 'cup-2026', 'a1b'])
    assert.deepEqual(validateEvent({ ...base(), slug }).errors, [], slug);
  assert.match(errorsOf({ name: '' }), /name/);
  assert.match(errorsOf({ name: 'two\nlines' }), /name/);
  assert.match(errorsOf({ name: 'x'.repeat(61) }), /name/);
  assert.match(errorsOf({ name: ' padded ' }), /name/);
  assert.match(errorsOf({ kind: 'cloud' }), /kind/);
  assert.match(errorsOf({ kind: undefined }), /kind/);
  assert.equal(validateEvent(null).errors.length, 1);
  assert.equal(validateEvent([]).errors.length, 1);
  assert.equal(validateEvent('x').event, null);
});

test('unknown fields are refused at every level, so a typo does not go unnoticed', () => {
  assert.match(errorsOf({ colour: 1 }), /colour: неизвестное поле/);
  assert.match(errorsOf({ brand: { colors: { accent: '#00d3ef', glow: '#fff000' } } }), /brand\.colors\.glow/);
  assert.match(errorsOf({ brand: { logoo: 'assets/x.png' } }), /brand\.logoo/);
  assert.match(errorsOf({ modules: { bookies: true } }), /modules\.bookies/);
  assert.match(errorsOf({ veto: { timer: 5 } }), /veto\.timer/);
  assert.match(errorsOf({ cameras: { zoom: 1 } }), /cameras\.zoom/);
  assert.match(errorsOf({ v: 2 }), /версия 2/);
});

test('colours are #rrggbb, paths stay inside assets/ or the event folder', () => {
  for (const color of ['red', '#fff', '#00d3e', '#00d3eff', 'rgb(0,0,0)', '#00d3ex', 5, null, 'url(javascript:1)'])
    assert.match(errorsOf({ brand: { colors: { accent: color } } }), /brand\.colors\.accent/, String(color));
  assert.deepEqual(validateEvent({ ...base(), brand: { colors: { accent: '#00D3EF' } } }).event.brand.colors.accent, '#00d3ef', 'lower-cased');
  const ok = ['assets/logo.png', 'events/winter-lan/brand/logo.svg', 'assets/fonts/A.woff2'];
  const bad = ['/etc/passwd.png', '../x.png', 'assets/../x.png', 'assets//x.png', 'http://evil.example/a.png', 'data:image/png;base64,AAAA', 'assets\\x.png',
    'events/other/logo.png', 'events/winter-lan/../other/x.png', 'assets/.hidden.png', 'assets/logo.exe', 'assets/logo', 'file:///x.png', '', 5];
  for (const path of ok) assert.equal(assetPathValid(path, 'winter-lan'), true, path);
  for (const path of bad) assert.equal(assetPathValid(path, 'winter-lan'), false, String(path));
  for (const path of bad) assert.match(errorsOf({ brand: { logo: path } }), /brand\.logo/, String(path));
  assert.match(errorsOf({ brand: { font: { display: 'Comic Sans' } } }), /brand\.font\.display/);
  assert.deepEqual(validateEvent({ ...base(), brand: { font: { display: 'system' } } }).errors, []);
});

test('modules, veto, cameras, source and people', () => {
  assert.match(errorsOf({ modules: { server: 'yes' } }), /modules\.server/);
  assert.match(errorsOf({ veto: { pool: ['Mirage'] } }), /veto\.pool/);
  assert.match(errorsOf({ veto: { pool: [...MAP_POOL.slice(0, 6), 'Mirage'] } }), /veto\.pool/);
  assert.match(errorsOf({ veto: { pool: [...MAP_POOL.slice(0, 6), 'Overpass'] } }), /veto\.pool/);
  assert.match(errorsOf({ veto: { format: 'BO7' } }), /veto\.format/);
  assert.match(errorsOf({ veto: { timerMinutes: 4 } }), /veto\.timerMinutes/);
  assert.match(errorsOf({ cameras: { frame: 'huge' } }), /cameras\.frame/);
  assert.match(errorsOf({ operators: ['not-an-email'] }), /operators/);
  assert.match(errorsOf({ operators: Array.from({ length: 51 }, (_, i) => `a${i}@x.ru`) }), /operators/);
  assert.deepEqual(validateEvent({ ...base(), operators: ['ops@example.com'] }).errors, []);
  assert.match(errorsOf({ bookmakers: { match: ['x'.repeat(61)] } }), /bookmakers\.match/);
  assert.match(errorsOf({ lobby: { faceit: 'yes' } }), /lobby\.faceit/);
  // kind decides the source
  assert.match(errorsOf({ kind: 'sheets' }), /source/);
  assert.match(errorsOf({ kind: 'sheets', source: { type: 'sheets', roster: { id: 'short', gid: '1' } } }), /source\.roster/);
  assert.match(errorsOf({ kind: 'sheets', source: { type: 'sheets', roster: { id: 'a'.repeat(30), gid: 'x' } } }), /source\.roster/);
  assert.match(errorsOf({ source: { type: 'sheets' } }), /source/);
  assert.match(errorsOf({ source: { type: 'manual', password: 'x' } }), /source/);
});

test('a manifest carries no secrets: any secret-looking field is an unknown field', () => {
  for (const key of ['faceitKey', 'rconPassword', 'token', 'apiKey', 'password'])
    assert.match(errorsOf({ [key]: 'x' }), new RegExp(`${key}: неизвестное поле`));
  assert.match(errorsOf({ lobby: { faceit: true, key: 'x' } }), /lobby/);
});

test('loadEvent: one error that lists everything wrong', () => {
  assert.throws(() => loadEvent({ slug: 'A', name: '', kind: 'x', brand: { colors: { accent: 'red' } } }),
    error => /slug/.test(error.message) && /name/.test(error.message) && /kind/.test(error.message) && /brand\.colors\.accent/.test(error.message));
});

test('brand readability: contrast is measured, bad brands get a warning, not a block', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
  const weak = loadEvent({ ...base(), brand: { colors: { ink: '#555555', black: '#444444', ban: '#00ff00', pick: '#00ff00' } } });
  const warnings = brandWarnings(weak).join(' | ');
  assert.match(warnings, /ink на black/);
  assert.match(warnings, /ban и pick совпадают/);
  assert.deepEqual(brandWarnings(loadEvent(base())), []);
});

test('an address is an event: the slug asked for, a branch with an event folder, else CyberClash', async () => {
  const { eventSlug, eventScript, DEFAULT_EVENT } = await import('../events/event-script.js');
  const exists = name => fs.existsSync(new URL(`../events/${name}/event.json`, import.meta.url));
  assert.equal(eventSlug({ branch: 'reu', exists }), 'reu');
  assert.equal(eventSlug({ branch: 'claude/gracious-sagan-apztcc', exists }), DEFAULT_EVENT);
  assert.equal(eventSlug({ branch: '_templates', exists }), DEFAULT_EVENT);
  assert.equal(eventSlug({ branch: 'no-such-event', exists }), DEFAULT_EVENT);
  assert.equal(eventSlug({ slug: 'reu', branch: 'x', exists }), 'reu');
  assert.throws(() => eventSlug({ slug: '../etc', exists }), /Нет события/);
  assert.throws(() => eventSlug({ slug: 'nope', exists }), /Нет события/);
  // The page gets what it shows, and nothing of the sheets.
  const reu = eventScript(json('events/reu/event.json'));
  assert.match(reu, /^window\.oneshotEvent=Object\.freeze\(\{"slug":"reu","name":"ЛАН РЭУ им\. Плеханова"/);
  assert.match(reu, /dataset\.kind="manual"/);
  const cc = eventScript(cyberclash());
  assert.match(cc, /dataset\.kind="sheets"/);
  assert.doesNotMatch(cc, /1e__ijBjufD19|source|operators/);
  // Every event folder is a valid event that names its own folder.
  for (const slug of fs.readdirSync(new URL('../events/', import.meta.url)).filter(name => exists(name))) {
    assert.equal(loadEvent(json(`events/${slug}/event.json`)).slug, slug, slug);
  }
  assert.deepEqual(enabledModules(loadEvent(json('events/reu/event.json'))), ['teams', 'matches', 'cameras', 'veto', 'server', 'seats', 'obs', 'settings']);
});
