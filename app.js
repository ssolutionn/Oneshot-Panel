import {
  CC3, DEFAULT_SOURCE, SEASON3_SOURCE, WOMENS_CS2_NAME, MLBB_SOURCE, scheduleRange, decodeGviz, parseTeams, parseSchedule, scheduleDay,
  parseSeason3Roster, season3Schedule, season3VdoAccess, validateSeason3VdoAccess,
  validMlbbSeed, connectMlbbCameras,
  defaultLineup, lineupCandidates, roleSuffix, selectedPlayers,
  validatePlayers, validateMatch, viewUrl, pushUrl, directorUrl,
  newStreamId, applyStreamIds, playerLine, vdoId, vdoPushId, rosterMatch,
  observerText, playerText, buildObs, safeFilename, validateMetadata,
  CAMERA_FRAMES, DEFAULT_CAMERA_LAYOUT_FRAME, cameraPlacement, cameraSourceSize, cameraRect, cameraGeometry, turnCameraPlacement, normalizeCamera, cameraCss, cameraViewUrl,
  MAP_POOL, VETO_RULES, validateVeto, appendVeto, vetoText,
  lanConfig, lanTeams, lanSchedule, mergeLanSchedule, newLanPrefix, seatTeam, lanSeatLinks, lanStageBroadcast, venueCameraRows, personKey, cardKey, LAN_SEATS, LAN_DEFAULT_BROADCASTS
} from './core.js';
import { BUILTIN_TOURNAMENTS, driveFolderId, savedTournaments, saveTournament, sheetTab,
  tournamentAssets, tournamentProfile, tournamentUrl } from './assets/tournament-profiles.js';

const $ = id => document.getElementById(id);
const SEASON3_ACCESS_KEY = 'oneshot-season3-vdo-access';
const SEASON3_ACCESS_HASH = '#vdo-season3=';
const SEASON3_ACCESS_HINT = `Открой закрытую ссылку оператора ${WOMENS_CS2_NAME}. Панель загрузит ключи VDO и откроет камеры и OBS JSON.`;
const game = document.documentElement.dataset.game;
const mlbbMode = game === 'mlbb';
const pageEvent = globalThis.oneshotEvent;
const dotaMode = (game === 'dota2' && pageEvent?.kind === 'manual') || pageEvent?.slug === 'dota2';
const reservesProfile = game && /^trudovye-rezervy-(?:dota2|cs2)$/.test(pageEvent?.slug || '');
const customTournament = game && !location.hash.startsWith(SEASON3_ACCESS_HASH) ? tournamentProfile(game, location.search) : null;
const cc3 = customTournament === CC3;
const eventStorage = key => customTournament ? `${key}-${game}-${customTournament.id}` :
  reservesProfile ? `${key}-${key.startsWith('oneshot-camera-') ? 'trurez' : pageEvent.slug}` :
  dotaMode ? `${key}-dota2` : key;
const state = {
  teams: [], schedule: [], a: '', b: '', keysA: [], keysB: [],
  matchKey: '', tab: 'observer', lastSync: null, stale: false,
  scheduleDay: '',
  source: { ...DEFAULT_SOURCE }, template: null, templateError: '', logos: {},
  veto: { format: 'BO3', first: 0, actions: [], matchKey: '' },
  cameras: readStorage(eventStorage('oneshot-camera-settings-v1')) || {}, cameraFrame: DEFAULT_CAMERA_LAYOUT_FRAME,
  pending: null, sheetTeams: [], streamIds: {}, regenAsk: '', exporting: false,
  webcamMode: readStorage(eventStorage('oneshot-webcam-mode-v1')) || (reservesProfile ? 'lan' : 'online'),
  vdoOptions: readStorage(eventStorage('oneshot-vdo-options-v1')) || { bitrate: 2500, fps: 30 }
};
let toastTimer, regenTimer, refreshId = 0, controller, templatePromise;

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

const savedSource = readStorage('webcam-desk-source');
if (savedSource &&
    /^[\w-]{20,100}$/.test(savedSource.id) &&
    /^\d+$/.test(savedSource.gid)) {
  state.source = {
    id: savedSource.id, gid: savedSource.gid,
    scheduleId: /^[\w-]{20,100}$/.test(savedSource.scheduleId || '') ?
      savedSource.scheduleId : savedSource.id,
    scheduleGid: /^\d+$/.test(savedSource.scheduleGid || '') ?
      savedSource.scheduleGid : null
  };
  // The schedule used to be the roster sheet's day tab «Матчи 14.10»; the
  // organizer's sheet has every day, so that old default moves over.
  if (state.source.scheduleId === state.source.id &&
      state.source.scheduleGid === '1758299905') {
    state.source.scheduleId = DEFAULT_SOURCE.scheduleId;
    state.source.scheduleGid = DEFAULT_SOURCE.scheduleGid;
  }
}
// LAN mode (lan.js edits it): the event's own teams, cameras fixed per seat.
// The address decides (event.js, events/<slug>/event.json): an event without
// sheets (kind manual) is always LAN, any other never is.
const LAN_STORE = eventStorage('oneshot-lan-v1');
const EVENT_LAN = !customTournament && globalThis.oneshotEvent?.kind === 'manual';
const venue = EVENT_LAN ? globalThis.oneshotEvent : null;
if (venue?.slug?.startsWith('trudovye-rezervy')) $('includeCards').checked = true;
const venueRows = venueCameraRows(venue);
const venueBroadcasts = [...new Set(venueRows.map(row => row.broadcast))].sort((a, b) => a - b);
const venueBroadcastStore = `oneshot-venue-broadcast-${venue?.slug}`;
let preferredBroadcast = readStorage(venueBroadcastStore);
if (venueBroadcasts.length) {
  $('airBroadcastPicker').hidden = false;
  $('airBroadcast').innerHTML = venueBroadcasts.map(n => `<option value="${n}">Трансляция ${n}</option>`).join('');
  $('airBroadcast').addEventListener('change', () => window.oneshotPanel.setVenueBroadcast(Number($('airBroadcast').value)));
}
if (dotaMode && customTournament) document.documentElement.dataset.kind = 'sheets';
function venueStageLabel(stage) {
  return venueRows.length ? stage.replace(/(^|[^\p{L}])Эфир(?=\s+\d+)/giu, '$1Трансляция') : stage;
}
function readLan(value) {
  const lan = lanConfig(value);
  if (reservesProfile) Object.assign(lan, { prefix: pageEvent.cameras.room, password: '' });
  for (const match of lan.matches) match.stage = venueStageLabel(match.stage).slice(0, 100);
  return lan;
}
state.lan = readLan(readStorage(LAN_STORE));
if (EVENT_LAN !== state.lan.on) {
  state.lan = lanConfig({ ...state.lan, on: EVENT_LAN,
    prefix: state.lan.prefix || venue?.cameras?.room || newLanPrefix(crypto.getRandomValues(new Uint8Array(4))) });
  writeStorage(LAN_STORE, state.lan);
}
// Initialize per-broadcast match storage after LAN state is loaded.
state.broadcastMatches = Object.fromEntries((state.lan.broadcasts || LAN_DEFAULT_BROADCASTS).map(n => [n, null]));
const initialLanSchedule = globalThis.oneshotEvent?.schedule;
const LAN_SCHEDULE_SEEN = `${LAN_STORE}-initial-schedule`;
if (EVENT_LAN && initialLanSchedule?.length && !readStorage(LAN_SCHEDULE_SEEN)) {
  if (!state.lan.matches.length) {
    state.lan = mergeLanSchedule(state.lan, initialLanSchedule, globalThis.oneshotEvent.veto.format);
    writeStorage(LAN_STORE, state.lan);
  }
  writeStorage(LAN_SCHEDULE_SEEN, true);
}
// Repair the first Labor Reserves match in browsers that already seeded the
// schedule and could remove a row. Keep the rest of the operator's schedule.
const firstFinal = venue?.slug === 'trudovye-rezervy' && initialLanSchedule?.find(match => match.id === 'tr0501');
const firstFinalRepair = `${LAN_STORE}-restore-tr0501`;
if (firstFinal && !readStorage(firstFinalRepair)) {
  const recovered = mergeLanSchedule(state.lan, [firstFinal], venue.veto.format);
  if (recovered.matches.length > state.lan.matches.length) {
    state.lan = { ...recovered, matches: [recovered.matches.at(-1), ...state.lan.matches] };
    if (writeStorage(LAN_STORE, state.lan)) writeStorage(firstFinalRepair, true);
  }
}
const seasonShortcut = new URL(location.href).searchParams.get('season');
const MLBB_ACCESS_KEY = eventStorage('oneshot-mlbb-access-v1');
const MLBB_ACCESS_HASH = '#mlbb-access=';
let mlbbSeed = readStorage(MLBB_ACCESS_KEY);
if (mlbbMode || customTournament) {
  state.source = customTournament ? { ...customTournament } : { ...MLBB_SOURCE };
  if (location.hash.startsWith(MLBB_ACCESS_HASH)) {
    const seed = location.hash.slice(MLBB_ACCESS_HASH.length);
    if (validMlbbSeed(seed)) {
      mlbbSeed = seed;
      writeStorage(MLBB_ACCESS_KEY, seed);
    }
    history.replaceState(history.state,'',location.pathname+location.search+'#prep');
  }
}
if (cc3 && !validMlbbSeed(mlbbSeed)) {
  mlbbSeed = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('');
  writeStorage(MLBB_ACCESS_KEY,mlbbSeed);
}
if (game) {
  const active = $('tournamentNav')?.querySelector(`[data-tournament-game="${game}"]`);
  active?.setAttribute('aria-current', 'page');
  if (active) document.querySelector('.site-header .brand').href = active.href;
}
if (mlbbMode || customTournament) {
  const eventName = customTournament?.name || globalThis.oneshotEvent.name;
  document.title = `${eventName} · Oneshot`;
  $('footerNote').textContent = `${eventName} · данные из Google Sheets`;
  $('settingsBtn').hidden = true;
  $('copyMlbbEntry').hidden = !validMlbbSeed(mlbbSeed);
  if (customTournament) $('copyMlbbEntry').textContent = 'Ссылка оператора';
  $('copyMlbbEntry').addEventListener('click', () => {
    const url = new URL(location.href);
    url.hash = MLBB_ACCESS_HASH + mlbbSeed;
    copy(url.href);
  });
}
const useSeason3ByDefault = globalThis.oneshotEvent?.slug === 'cyberclash' && savedSource?.selected !== true &&
  ['id', 'gid', 'scheduleId', 'scheduleGid'].every(key => state.source[key] === DEFAULT_SOURCE[key]);
if (!state.lan.on && !mlbbMode && !customTournament) {
  if (seasonShortcut === '2') state.source = { ...DEFAULT_SOURCE };
  else if (['1', '3'].includes(seasonShortcut) || useSeason3ByDefault) state.source = { ...SEASON3_SOURCE };
}
function isSeason3(source = state.source) {
  return !state.lan.on && !mlbbMode && !customTournament && source.id === SEASON3_SOURCE.id && source.gid === SEASON3_SOURCE.gid;
}
let season3Access = readStorage(SEASON3_ACCESS_KEY);
function saveSeason3Access(access) {
  season3Access = access;
  return writeStorage(SEASON3_ACCESS_KEY, access);
}
function activateSeason3Access() {
  if (state.lan.on || mlbbMode || customTournament || !location.hash.startsWith(SEASON3_ACCESS_HASH)) return '';
  const url = new URL(location.href);
  const token = url.hash.slice(SEASON3_ACCESS_HASH.length);
  // This fragment is a private setup link. Keep it out of the address bar and
  // browser history after consuming it, even if browser storage is blocked.
  url.hash = 'prep';
  history.replaceState(history.state, '', url);
  try {
    if (!/^[A-Za-z0-9_-]{1,16384}$/.test(token)) throw new Error('Invalid VDO link');
    const bytes = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const access = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!validateSeason3VdoAccess(access)) throw new Error('Invalid VDO access');
    // Preserve IDs created later for substitutes if they belong to the same
    // room. The invitation supplies the authoritative IDs it already knows.
    const merged = Object.fromEntries(Object.entries(access).map(([name, team]) => {
      const saved = season3Access?.[name];
      return [name, saved?.room === team.room && saved?.password === team.password ?
        { ...team, ids: { ...saved.ids, ...team.ids } } : team];
    }));
    state.source = { ...SEASON3_SOURCE };
    url.searchParams.delete('season');
    history.replaceState(history.state, '', url);
    writeStorage('webcam-desk-source', { ...state.source, selected: true });
    return saveSeason3Access(validateSeason3VdoAccess(merged) ? merged : access) ? '' :
      'Ключи VDO подключены в этой вкладке. Браузер не разрешил сохранить их для следующего входа.';
  } catch {
    return 'Ссылка подключения VDO неполная или повреждена.';
  }
}
const season3LinkError = activateSeason3Access();
// Pasting the private link into the current panel tab can change only the fragment.
window.addEventListener('hashchange', () => {
  if (!state.lan.on && location.hash.startsWith(SEASON3_ACCESS_HASH)) location.reload();
  if ((mlbbMode || customTournament) && location.hash.startsWith(MLBB_ACCESS_HASH)) location.reload();
});
function matchStorageKey() {
  if (customTournament) return eventStorage('oneshot-tournament-match');
  if (reservesProfile) return eventStorage('oneshot-webcam-match-v1');
  if (mlbbMode) return 'oneshot-mlbb-match';
  return isSeason3() ? 'oneshot-season3-match' : eventStorage('oneshot-webcam-match-v1');
}
function streamStorageKey() {
  if (mlbbMode) return 'oneshot-mlbb-stream-ids';
  return isSeason3() ? 'oneshot-season3-stream-ids' : 'oneshot-stream-ids';
}
// New stream IDs made with ↻ next to a player (core.applyStreamIds).
state.streamIds = readStorage(streamStorageKey()) || {};
// A saved match belongs to the data source it was picked from.
function sourceTag() {
  if (customTournament) return JSON.stringify([game, customTournament.id]);
  if (mlbbMode) return JSON.stringify(['cyberclash','mlbb']);
  if (isSeason3()) return JSON.stringify(['cyberclash', 3]);
  return state.lan.on ? JSON.stringify(['lan', state.lan.prefix]) : JSON.stringify(state.source);
}
const savedMatch = readStorage(matchStorageKey());
const CAMERA_FRAME_STORE = eventStorage('oneshot-camera-frame-v1');
const savedCameraFrame=readStorage(CAMERA_FRAME_STORE);
const validCameraFrame = value => typeof value === 'string' && (value === 'custom' || Object.hasOwn(CAMERA_FRAMES, value));
if(validCameraFrame(savedCameraFrame))state.cameraFrame=savedCameraFrame;
else if(Object.hasOwn(CAMERA_FRAMES,globalThis.oneshotEvent?.cameras?.frame))state.cameraFrame=globalThis.oneshotEvent.cameras.frame;
const CAMERA_LAYOUT_STORE = eventStorage('oneshot-camera-layout-v1');
const cameraSizes = {
  custom: { width: 1440, height: 1080 },
  guide: { width: 1350, height: 1080, enabled: true },
  guideTwo: { width: 1200, height: 960, enabled: false }
};
function normalizeCameraLayout(value) {
  return Object.fromEntries(Object.entries(cameraSizes).map(([key, defaults]) => {
    const row = value?.[key];
    const size = (axis, max) => Number.isFinite(row?.[axis]) ? Math.round(Math.min(max, Math.max(16, row[axis]))) : defaults[axis];
    return [key, { width: size('width', 1920), height: size('height', 1080),
      ...('enabled' in defaults ? { enabled: typeof row?.enabled === 'boolean' ? row.enabled : defaults.enabled } : {}) }];
  }));
}
let cameraLayout = normalizeCameraLayout(readStorage(CAMERA_LAYOUT_STORE));
function centeredCameraRect({width, height}) {
  return { x: Math.floor((1920 - width) / 2), y: Math.floor((1080 - height) / 2), width, height };
}
function selectedCameraFrame() {
  return state.cameraFrame === 'custom' ? centeredCameraRect(cameraLayout.custom) : state.cameraFrame;
}
$('cameraFrame').value=state.cameraFrame;
if (savedMatch && savedMatch.source === sourceTag()) {
  for (const key of ['a', 'b', 'matchKey']) {
    if (typeof savedMatch[key] === 'string') state[key] = savedMatch[key];
  }
  for (const key of ['keysA', 'keysB']) {
    if (Array.isArray(savedMatch[key]) &&
        savedMatch[key].length <= 5 &&
        savedMatch[key].every(k => typeof k === 'string')) {
      state[key] = savedMatch[key];
    }
  }
  if (savedMatch.tab === 'players') state.tab = 'players';
  if (savedMatch.broadcastMatches && typeof savedMatch.broadcastMatches === 'object') {
    state.broadcastMatches = { ...state.broadcastMatches, ...savedMatch.broadcastMatches };
  }
  try {
    validateVeto(savedMatch.veto.actions,
      savedMatch.veto.format, savedMatch.veto.first);
    state.veto = savedMatch.veto;
  } catch { /* Ignore invalid stored progress. */ }
}
$('matchTime').value =
  ((mlbbMode || isSeason3()) && savedMatch?.source === sourceTag() && state.matchKey && savedMatch.time === '') ||
  !validateMetadata(savedMatch?.time || '', 'Матч') ?
    savedMatch.time :
    new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow', hour: '2-digit',
      minute: '2-digit', hourCycle: 'h23'
    }).format(new Date());
$('matchStage').value =
  typeof savedMatch?.stage === 'string' ?
    venueStageLabel(savedMatch.stage).slice(0, 100) : '';

function persist() {
  writeStorage(matchStorageKey(), {
    source: sourceTag(),
    a: state.a, b: state.b, keysA: state.keysA, keysB: state.keysB,
    matchKey: state.matchKey, time: $('matchTime').value,
    stage: $('matchStage').value, tab: state.tab, veto: state.veto,
    broadcastMatches: state.broadcastMatches
  });
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  })[c]);
}
function applyIds() {
  // A LAN seat's stream is fixed: the new IDs saved for the sheet players stay
  // untouched (pruning them against LAN keys would lose them for good).
  const applied = state.lan.on || mlbbMode || customTournament ? { teams: state.sheetTeams } : applyStreamIds(state.sheetTeams, state.streamIds);
  state.teams = applied.teams.map(team=>({...team,players:team.players.map(player=>({
    ...player,camera:playerCamera(player)
  }))}));
  if (state.lan.on || mlbbMode || customTournament) return;
  state.streamIds = applied.saved;
  writeStorage(streamStorageKey(), state.streamIds);
}
const CAMERA_STORE=eventStorage('oneshot-camera-settings-v1');
window.addEventListener('storage', event => {
  if (event.key !== CAMERA_STORE || !state.lan.on) return;
  const updated = readStorage(CAMERA_STORE);
  if (!updated || typeof updated !== 'object' || Array.isArray(updated)) return;
  state.cameras = updated;
  applyIds();
  render();
  if (cameraEditor) updateCameraPreview();
});
const CAMERA_FORMAT_STORE=eventStorage('oneshot-camera-portrait-v1');
const savedPortraitStreams=readStorage(CAMERA_FORMAT_STORE);
const portraitStreams=savedPortraitStreams && typeof savedPortraitStreams==='object' && !Array.isArray(savedPortraitStreams) ? savedPortraitStreams : {};
function cameraKey(player) {
  // On a LAN the framing belongs to the seat's webcam, whoever sits there.
  if(state.lan.on)return JSON.stringify(['lan',player.id]);
  return JSON.stringify([state.source.id,state.source.gid,player.key]);
}
function cameraSettingsKey(player, portrait) {
  const key=cameraKey(player);
  return portrait ? key+':portrait' : key;
}
function playerCamera(player) {
  const portrait=!!player.id && portraitStreams[cameraKey(player)]===player.id;
  return normalizeCamera({ ...state.cameras[cameraSettingsKey(player,portrait)], portrait });
}
let cameraEditor=null,cameraPreview=null,cameraPreviewTimer,cameraPreviewPoll,cameraPreviewCss='',cameraPreviewAck=false,cameraPreviewRequest='',cameraPreviewSequence=0;
function editorPlayer() {
  const player=cameraEditor ? chosen(cameraEditor.side)[cameraEditor.slot] : null;
  return player && cameraKey(player)===cameraEditor.key ? player : null;
}
function cameraPreviewStyle(camera) {
  // Only the video paints above our backdrop, including while VDO connects.
  return cameraCss(camera, selectedCameraFrame(), true)+'body *{visibility:hidden!important;}body video{visibility:visible!important;}';
}
function cameraPreviewLoading(loading) {
  $('cameraPreviewBox').dataset.loading=String(loading);
  $('cameraPreviewBox').parentElement.dataset.loading=String(loading);
}
function probeCameraPreview() {
  const player=editorPlayer();
  if(!player || !cameraPreview?.isConnected)return;
  const css=cameraPreviewStyle(player.camera);
  if(css!==cameraPreviewCss){
    cameraPreviewCss=css;
    cameraPreviewRequest='camera-preview-'+(++cameraPreviewSequence);
    cameraPreviewAck=false;
  }
  const target=cameraPreview.contentWindow;
  // A document's load event does not mean VDO's async API is listening yet.
  // Retry unacknowledged styles. The separate stats request is queued after
  // the style message, so its correlated reply acknowledges that ordering.
  if(!cameraPreviewAck)target?.postMessage({style:css},'https://vdo.ninja');
  target?.postMessage({getStats:true,streamID:player.id,cib:cameraPreviewRequest},'https://vdo.ninja');
}
window.addEventListener('message',event=>{
  if(!cameraPreview || event.source!==cameraPreview.contentWindow || event.origin!=='https://vdo.ninja')return;
  const data=event.data;
  if(!data || typeof data!=='object')return;
  if(data.action==='view-connection' && data.value===false){
    cameraPreviewCss='';cameraPreviewRequest='';cameraPreviewAck=false;cameraPreviewLoading(true);return;
  }
  if(!cameraPreviewRequest || data.cib!==cameraPreviewRequest || !Object.hasOwn(data,'stats'))return;
  cameraPreviewAck=true;
  const tracks=data.stats && typeof data.stats==='object' ? Object.values(data.stats) : [];
  const ready=tracks.some(track=>
    track && typeof track==='object' && (
      [track._framesDecoded,track._decodeFrames,track.framesDecoded].some(n=>Number.isFinite(n) && n>0) ||
      (track._type==='video' || /video/i.test(track.type || '')) && Number.isFinite(track.FPS) && track.FPS>0 &&
        track._frameWidth>0 && track._frameHeight>0));
  cameraPreviewLoading(!ready);
  const player=editorPlayer();
  if(!ready || !player || cameraEditor.drag || Object.values(cameraPlacementFields).includes(document.activeElement?.id))return;
  const media=tracks.find(track=> (track?._frameWidth ?? track?.frameWidth)>0 && (track?._frameHeight ?? track?.frameHeight)>0);
  if(!media)return;
  const portrait=Number(media._frameHeight ?? media.frameHeight)>Number(media._frameWidth ?? media.frameWidth);
  if(portrait===!!player.camera.portrait)return;
  const key=cameraKey(player);
  if(portrait)portraitStreams[key]=player.id;
  else delete portraitStreams[key];
  writeStorage(CAMERA_FORMAT_STORE,portraitStreams);
  applyIds();
  updateCameraPreview();
});
function placeCameraElement(element, rect) {
  const bounds = { left: rect.x/1920, top: rect.y/1080, width: rect.width/1920, height: rect.height/1080 };
  for (const [name, ratio] of Object.entries(bounds)) element.style.setProperty('--camera-'+name, ratio*100+'%');
}
function updateCameraPreview() {
  const player=editorPlayer();
  if(!player){$('cameraDialog').close();return;}
  const config=normalizeCamera(player.camera);
  const rect=cameraEditor.draft || cameraPlacement(config, selectedCameraFrame(), true);
  const geometry = cameraGeometry(cameraEditor.draft ? {camera:{...config, placement:rect}} : player, selectedCameraFrame(), true);
  const source=cameraSourceSize(config);
  $('cameraRotation').value=String(config.rotation);
  $('cameraZoom').value=String(Math.round(config.zoom*100));
  $('cameraZoomValue').value=Math.round(config.zoom*100)+'%';
  placeCameraElement($('cameraPreviewBox'), rect);
  placeCameraElement($('cameraPlacement'), rect);
  const scale = $('cameraPreviewStage').getBoundingClientRect().width / 1920;
  cameraPreview.style.width = source.width+'px';
  cameraPreview.style.height = source.height+'px';
  cameraPreview.style.transform = `translate(${(geometry.x-rect.x)*scale}px, ${(geometry.y-rect.y)*scale}px) ` +
    `rotate(${geometry.rotation}deg) scale(${geometry.width*scale/source.width}, ${geometry.height*scale/source.height})`;
  for (const [key, id] of Object.entries(cameraPlacementFields)) $(id).value = String(rect[key]);
  $('cameraEdgeDistance').textContent = `Слева ${rect.x} · сверху ${rect.y} · справа ${1920-rect.x-rect.width} · снизу ${1080-rect.y-rect.height} px`;
  for (const [key, id] of [['guide','cameraGuide'], ['guideTwo','cameraGuideTwo']]) {
    const guide = $(id);
    guide.hidden = !cameraLayout[key].enabled;
    placeCameraElement(guide, centeredCameraRect(cameraLayout[key]));
  }
  if(!cameraPreviewTimer)cameraPreviewTimer=setTimeout(()=>{
    cameraPreviewTimer=null;
    probeCameraPreview();
  },50);
}
function saveCamera(patch) {
  const player=editorPlayer();
  if(!player)return;
  const config=normalizeCamera({...player.camera,...patch});
  if(config.placement && 'rotation' in patch && !('placement' in patch)) {
    config.placement=turnCameraPlacement(config.placement,player.camera.rotation,config.rotation);
  }
  const stored=readStorage(CAMERA_STORE);
  state.cameras={...state.cameras,...(stored && typeof stored==='object' ? stored : {}),
    [cameraSettingsKey(player,player.camera.portrait)]:config};
  const kept=writeStorage(CAMERA_STORE,state.cameras);
  applyIds();
  render();
  updateCameraPreview();
  $('cameraSaveHint').textContent=kept ?
    'Сохранено для игрока. Настройки попадут в следующий JSON и отправку в OBS.' :
    'Настройки работают сейчас. Браузер запретил сохранение для следующего открытия.';
}
function openCamera(side,slot) {
  const player=chosen(side)[slot];
  if(!player)return;
  cameraEditor={side,slot,key:cameraKey(player)};
  $('cameraHeading').textContent='Кадр: '+getTeam(side).name+' / '+player.nick;
  $('cameraSaveHint').textContent='Предпросмотр без звука. Игрок должен включить свою вебку.';
  cameraPreview=document.createElement('iframe');
  cameraPreviewCss='';
  const preview=cameraPreview;
  cameraPreview.title='Предпросмотр камеры '+player.nick;
  cameraPreview.allow='autoplay';
  cameraPreview.referrerPolicy='no-referrer';
  const url=new URL(cameraViewUrl(player, {}, selectedCameraFrame(), true));
  url.searchParams.set('b64css',btoa(cameraPreviewStyle(player.camera)));
  url.searchParams.set('darkmode','');url.searchParams.set('noaudio','');
  cameraPreview.src=url.href;
  cameraPreviewLoading(true);
  cameraPreview.addEventListener('load',()=>{
    if(cameraPreview===preview && preview.isConnected){
      cameraPreviewCss='';cameraPreviewRequest='';cameraPreviewAck=false;
      cameraPreviewLoading(true);
      updateCameraPreview();
    }
  });
  $('cameraPreviewBox').replaceChildren(cameraPreview);
  cameraPreviewPoll=setInterval(probeCameraPreview,1000);
  $('cameraDialog').showModal();
  updateCameraPreview();
}
$('closeCamera').addEventListener('click',()=>$('cameraDialog').close());
$('cameraDialog').addEventListener('close',()=>{
  clearTimeout(cameraPreviewTimer);
  clearInterval(cameraPreviewPoll);
  cameraPreviewTimer=null;
  cameraPreview?.remove();cameraPreview=null;cameraEditor=null;
});
const cameraPlacementFields = { x:'cameraPlaceX', y:'cameraPlaceY', width:'cameraPlaceWidth', height:'cameraPlaceHeight' };
const cameraOverlay = $('cameraPlacement');
new ResizeObserver(() => { if (cameraEditor) updateCameraPreview(); }).observe($('cameraPreviewStage'));
for (const [key, id] of Object.entries(cameraPlacementFields)) $(id).addEventListener('change', () => {
  const player=editorPlayer();
  if(!player)return;
  const rect=cameraPlacement(player.camera, selectedCameraFrame(), true);
  const value=$(id).valueAsNumber;
  if(!Number.isFinite(value))return updateCameraPreview();
  saveCamera({placement:{...rect,[key]:value}});
});
cameraOverlay.addEventListener('pointerdown', event => {
  const player=editorPlayer();
  if(!player || event.button!==0 || !event.isPrimary)return;
  const rect=cameraPlacement(player.camera, selectedCameraFrame(), true);
  cameraEditor.drag={ rect, grip:event.target.dataset.cameraGrip || '', id:event.pointerId,
    x:event.clientX, y:event.clientY, scale:1920/$('cameraPreviewStage').getBoundingClientRect().width };
  cameraOverlay.setPointerCapture(event.pointerId);
  event.preventDefault();
});
cameraOverlay.addEventListener('pointermove', event => {
  const drag=cameraEditor?.drag;
  if(drag?.id!==event.pointerId)return;
  const dx=(event.clientX-drag.x)*drag.scale,dy=(event.clientY-drag.y)*drag.scale;
  const {rect,grip}=drag;
  const snap=(value, anchors) => {
    const anchor=anchors.find(point=>Math.abs(value-point)<=8);
    return !event.altKey && anchor!==undefined ? anchor : value;
  };
  let {x,y,width,height}=rect;
  if(!grip){
    x=snap(x+dx,[0,(1920-width)/2,1920-width]);
    y=snap(y+dy,[0,(1080-height)/2,1080-height]);
  }
  if(grip.includes('w')){x=Math.min(x+width-16,snap(x+dx,[0,960,1920]));width+=rect.x-x;}
  if(grip.includes('n')){y=Math.min(y+height-16,snap(y+dy,[0,540,1080]));height+=rect.y-y;}
  if(grip.includes('e'))width=Math.max(16,snap(x+width+dx,[0,960,1920])-x);
  if(grip.includes('s'))height=Math.max(16,snap(y+height+dy,[0,540,1080])-y);
  cameraEditor.draft=cameraRect({x,y,width,height});
  updateCameraPreview();
});
function finishCameraDrag(event, commit) {
  if(cameraEditor?.drag?.id!==event.pointerId)return;
  const placement=cameraEditor.draft;
  delete cameraEditor.drag;
  delete cameraEditor.draft;
  if(commit && placement)saveCamera({placement});
  else updateCameraPreview();
}
cameraOverlay.addEventListener('pointerup', event=>finishCameraDrag(event,true));
cameraOverlay.addEventListener('pointercancel', event=>finishCameraDrag(event,false));
cameraOverlay.addEventListener('lostpointercapture', event=>finishCameraDrag(event,false));
$('cameraRotation').addEventListener('change',()=>saveCamera({rotation:Number($('cameraRotation').value)}));
$('cameraRotate').addEventListener('click',()=>{
  const player=editorPlayer();if(player)saveCamera({rotation:(normalizeCamera(player.camera).rotation+90)%360});
});
$('cameraReset').addEventListener('click',()=>saveCamera({rotation:0,panX:50,panY:50,zoom:1,placement:null}));
$('cameraZoom').addEventListener('input',()=>saveCamera({zoom:Number($('cameraZoom').value)/100}));
for(const button of document.querySelectorAll('[data-camera-zoom]'))button.addEventListener('click',()=>{
  const player=editorPlayer();if(player)saveCamera({zoom:normalizeCamera(player.camera).zoom+Number(button.dataset.cameraZoom)/100});
});
for(const button of document.querySelectorAll('[data-camera-pan]')) {
  button.addEventListener('click',()=>{
    const player=editorPlayer();if(!player)return;
    const c=normalizeCamera(player.camera);
    const [axis,delta]=button.dataset.cameraPan.split(':');
    saveCamera(axis==='center' ? {panX:50,panY:50} : {[axis]:c[axis]+Number(delta)});
  });
}
$('webcamMode').value = state.webcamMode === 'lan' ? 'lan' : 'online';
$('vdoLanSettings').hidden = state.webcamMode !== 'lan';
if ($('vdoCodec')) $('vdoCodec').value = state.vdoOptions.codec || 'h264';
if ($('vdoBitrate')) $('vdoBitrate').value = state.vdoOptions.bitrate || 2500;
if ($('vdoFps')) $('vdoFps').value = state.vdoOptions.fps || 30;
if ($('vdoLowLatency')) $('vdoLowLatency').checked = state.vdoOptions.lowLatency !== false;
$('webcamMode').addEventListener('change', () => {
  state.webcamMode = $('webcamMode').value;
  $('vdoLanSettings').hidden = state.webcamMode !== 'lan';
  writeStorage(eventStorage('oneshot-webcam-mode-v1'), state.webcamMode);
});
for (const id of ['vdoCodec','vdoBitrate','vdoFps','vdoLowLatency']) $(id)?.addEventListener('change', () => { state.vdoOptions = { codec: $('vdoCodec').value, bitrate: Number($('vdoBitrate').value), fps: Number($('vdoFps').value), lowLatency: $('vdoLowLatency').checked }; writeStorage(eventStorage('oneshot-vdo-options-v1'), state.vdoOptions); });
$('cameraFrame').addEventListener('change',()=>{
  state.cameraFrame=validCameraFrame($('cameraFrame').value) ? $('cameraFrame').value : DEFAULT_CAMERA_LAYOUT_FRAME;
  if(state.cameraFrame==='custom')$('cameraPresetSettings').open=true;
  writeStorage(CAMERA_FRAME_STORE,state.cameraFrame);
  renderOutput();
  if(cameraEditor)updateCameraPreview();
});
const cameraLayoutFields = { custom:'cameraCustom', guide:'cameraGuide', guideTwo:'cameraGuideTwo' };
function displayCameraLayout() {
  for (const [key,prefix] of Object.entries(cameraLayoutFields)) {
    const row=cameraLayout[key];
    $(prefix+'Width').value=String(row.width);
    $(prefix+'Height').value=String(row.height);
    if(key!=='custom')$(prefix+'Enabled').checked=row.enabled;
  }
  $('cameraFrame').value=state.cameraFrame;
}
function setCameraLayout(layout, frame) {
  cameraLayout=normalizeCameraLayout(layout);
  state.cameraFrame=validCameraFrame(frame) ? frame : DEFAULT_CAMERA_LAYOUT_FRAME;
  const layoutSaved=writeStorage(CAMERA_LAYOUT_STORE,cameraLayout);
  const frameSaved=writeStorage(CAMERA_FRAME_STORE,state.cameraFrame);
  displayCameraLayout();
  renderOutput();
  if(cameraEditor)updateCameraPreview();
  return layoutSaved && frameSaved;
}
displayCameraLayout();
for (const [key, prefix] of Object.entries(cameraLayoutFields)) {
  const update = () => {
    const row={ width:$(prefix+'Width').valueAsNumber, height:$(prefix+'Height').valueAsNumber };
    if(!Number.isFinite(row.width) || !Number.isFinite(row.height))return displayCameraLayout();
    if(key!=='custom')row.enabled=$(prefix+'Enabled').checked;
    setCameraLayout({...cameraLayout,[key]:row},key==='custom' ? 'custom' : state.cameraFrame);
  };
  $(prefix+'Width').addEventListener('change',update);
  $(prefix+'Height').addEventListener('change',update);
  $(prefix+'Enabled')?.addEventListener('change',update);
}

if ($('cameraPresetSave')) {
  const libraryKey='oneshot-camera-presets-v1', slug='camera-layout_preset';
  const tokenPattern=/^[A-Za-z0-9_-]{21}[AQgw]$/;
  const presetHash='#camera-preset=';
  const cached=readStorage(libraryKey);
  let presets=Array.isArray(cached) ? cached.filter(row=>typeof row?.name==='string' && tokenPattern.test(row?.token)) : [];
  const list=$('cameraPresetList'), status=$('cameraPresetStatus');
  let busy=false;
  function showPresets(selected='') {
    list.replaceChildren(new Option('Выбери пресет',''), ...presets.map(row=>new Option(row.name,row.token)));
    list.value=selected;
    $('cameraPresetCopy').disabled=!list.value;
    $('cameraPresetLoad').disabled=busy || !list.value;
    $('cameraPresetSave').disabled=busy;
  }
  function rememberPreset(name, token) {
    presets=[{name,token},...presets.filter(row=>row.token!==token)].slice(0,30);
    writeStorage(libraryKey,presets);
    showPresets(token);
  }
  async function openCameraPreset(token) {
    if(!tokenPattern.test(token) || busy)return;
    busy=true;showPresets(token);
    status.textContent='Загружаем пресет…';
    try {
      const {fetchShortDocument}=await import('/assets/veto-short-links.js');
      const preset=await fetchShortDocument(location.origin,slug,token);
      if(preset?.v!==1 || typeof preset.name!=='string' || !validCameraFrame(preset.frame) || !preset.layout)throw Error('preset');
      const name=preset.name.trim().slice(0,48);
      if(!name)throw Error('preset');
      const kept=setCameraLayout(preset.layout,preset.frame);
      rememberPreset(name,token);
      $('cameraPresetName').value=name;
      status.textContent=kept ? `Применён пресет «${name}».` : `Пресет «${name}» применён в этой вкладке.`;
    }catch{status.textContent='Не удалось загрузить пресет. Проверь ссылку и повтори.';}
    finally{busy=false;showPresets(list.value);}
  }
  list.addEventListener('change',()=>showPresets(list.value));
  $('cameraPresetLoad').addEventListener('click',()=>openCameraPreset(list.value));
  $('cameraPresetCopy').addEventListener('click',()=>{
    if(tokenPattern.test(list.value))copy(new URL('/'+presetHash+list.value,location.origin).href);
  });
  $('cameraPresetSave').addEventListener('click', async ()=>{
    if(busy)return;
    const name=$('cameraPresetName').value.trim().slice(0,48);
    if(!name){status.textContent='Укажи имя пресета.';$('cameraPresetName').focus();return;}
    const preset={v:1,name,frame:state.cameraFrame,layout:cameraLayout};
    busy=true;showPresets(list.value);
    status.textContent='Сохраняем на сервер…';
    try {
      const {storeShortDocument}=await import('/assets/veto-short-links.js');
      const token=await storeShortDocument(location.origin,slug,preset);
      rememberPreset(name,token);
      status.textContent=`Пресет «${name}» сохранён на сервере.`;
    }catch{status.textContent='Сервер не сохранил пресет. Текущие размеры доступны в панели.';}
    finally{busy=false;showPresets(list.value);}
  });
  function openPresetHash() {
    if(!location.hash.startsWith(presetHash))return;
    const token=location.hash.slice(presetHash.length);
    $('cameraSettings').open=true;
    $('cameraPresetSettings').open=true;
    if(!tokenPattern.test(token)){status.textContent='Ссылка на пресет неполная.';return;}
    history.replaceState(history.state,'',location.pathname+location.search+'#prep');
    openCameraPreset(token);
  }
  showPresets();
  window.addEventListener('hashchange',openPresetHash);
  openPresetHash();
}
// ↻ next to a player: a new stream ID, so a leaked link stops being theirs.
// The new message for the player is copied right away.
function regenerate(side, slot) {
  const team = getTeam(side), player = chosen(side)[slot];
  if (!team || !player) return;
  state.streamIds[player.key] = { id: newStreamId(player.nick), was: player.sheetId ?? player.id };
  applyIds();
  render();
  const fresh = chosen(side)[slot];
  copy(playerLine(fresh, camOrigin())).then(() => toast(
    `Новая ссылка для ${fresh.nick} скопирована — отправь игроку. Старая больше не его. ` +
    'В OBS камеру обновит «Отправить в OBS» (или новый JSON).'));
  document.dispatchEvent(new CustomEvent('oneshot:stream-id', { detail: { team: team.name, nick: fresh.nick } }));
}
// ✎ next to a player: the ID the player really joined with (an old link, a
// typo), so OBS and the webcam status follow their camera. The player keeps
// their link; «вернуть» goes back to the sheet's ID.
function setStreamId(side, slot) {
  const team = getTeam(side), player = chosen(side)[slot];
  if (!team || !player) return;
  const typed = window.prompt(`${player.nick}: ID потока, под которым игрок зашёл в VDO.Ninja ` +
    '(то, что после push= в его ссылке):', player.id);
  if (typed === null) return;
  const id = vdoPushId(typed);
  if (!id) return toast('Нужен настоящий PUSH ID или полная ссылка VDO.Ninja с параметром push=.');
  if (id.length < 2) return toast('PUSH ID слишком короткий.');
  const was = player.sheetId ?? player.id;
  if (id === was) delete state.streamIds[player.key];
  else state.streamIds[player.key] = { id, was, manual: true };
  applyIds();
  render();
  toast(`Вебка ${player.nick}: ID ${id}. В OBS камеру обновит «Отправить в OBS» (или новый JSON).`);
  document.dispatchEvent(new CustomEvent('oneshot:stream-id', { detail: { team: team.name, nick: player.nick } }));
}
function unregenerate(side, slot) {
  const player = chosen(side)[slot];
  if (!player?.sheetId) return;
  delete state.streamIds[player.key];
  applyIds();
  render();
  toast(`У ${player.nick} снова ссылка из таблицы.`);
  document.dispatchEvent(new CustomEvent('oneshot:stream-id', { detail: { nick: player.nick } }));
}
function sharedVenue() {
  return Boolean(venue?.cameras?.room && state.lan.prefix === venue.cameras.room);
}
function matchVenueBroadcast() {
  const broadcast = lanStageBroadcast($('matchStage').value);
  return venueBroadcasts.includes(broadcast) ? broadcast : 0;
}
function activeVenueBroadcast() {
  const fixed = Number(/^tr[a-z2-9]{6}([1-9])$/.exec(state.lan.prefix)?.[1]);
  if (venueBroadcasts.includes(fixed)) return fixed;
  return matchVenueBroadcast() || (venueBroadcasts.includes(preferredBroadcast) ? preferredBroadcast : venueBroadcasts[0]);
}
function venueLineup(team) {
  const keys = defaultLineup(team);
  if (!venue?.slug?.startsWith('trudovye-rezervy')) return keys;
  const used = new Set(keys.filter(Boolean));
  const remaining = team?.players.filter(player => player.nick && !used.has(player.key)) || [];
  for (let i = 0; i < LAN_SEATS; i++) if (!keys[i]) keys[i] = remaining.shift()?.key || '';
  return keys;
}
function venueMatchForBroadcast(broadcast) {
  if (!venueBroadcasts.includes(broadcast)) return null;
  const today = mskToday();
  const matches = state.schedule.filter(match => !match.unavailable &&
    lanStageBroadcast(match.stage) === broadcast && match.team1 && match.team2 &&
    match.stage.startsWith(today));
  if (!matches.length) return null;
  const mskClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(new Date());
  return matches.filter(match => match.time <= mskClock).at(-1) || matches[0];
}
function seatLinks(all = false) {
  const broadcast = activeVenueBroadcast();
  const rows = sharedVenue() ? (all ? venueRows : venueRows.filter(row => row.broadcast === broadcast)) : [];
  return lanSeatLinks(state.lan, rows);
}
function getTeam(side) {
  const team = state.teams.find(t => t.name === state[side]);
  if (!state.lan.on || !team) return team;
  const broadcast = activeVenueBroadcast();
  const rows = sharedVenue() ? venueRows.filter(row => row.broadcast === broadcast) : [];
  const seated = seatTeam(team, side, state[side === 'a' ? 'keysA' : 'keysB'], state.lan, rows);
  return { ...seated, players: seated.players.map(p => p.id ?
    { ...p, camera: playerCamera(p) } : p) };
}
function chosen(side) {
  return selectedPlayers(getTeam(side),
    state[side === 'a' ? 'keysA' : 'keysB']);
}
function assignPlayer(side, slot, key) {
  if (!['a', 'b'].includes(side) || !Number.isInteger(slot) || slot < 0 || slot >= LAN_SEATS) return;
  const team = getTeam(side);
  if (!team || (key && !team.players.some(player => player.key === key))) return;
  const keys = state[side === 'a' ? 'keysA' : 'keysB'];
  const previous = key ? keys.indexOf(key) : -1;
  if (previous >= 0 && previous !== slot) keys[previous] = keys[slot] || '';
  keys[slot] = key;
  render();
}
function valid() {
  if ((mlbbMode || customTournament) && !validMlbbSeed(mlbbSeed)) return 'Открой закрытую ссылку оператора турнира, чтобы получить ссылки игроков и OBS JSON.';
  if (isSeason3() && state.teams.length && !state.teams[0].room) return SEASON3_ACCESS_HINT;
  return validateMatch(getTeam('a'), getTeam('b'),
    state.keysA, state.keysB);
}
function showError(text) {
  $('errorBox').textContent = text;
  $('errorBox').hidden = !text;
}
// The site's live.js (OBS, webcam status, veto overlay) and lobby.js follow
// the panel through this snapshot; the Claude artifact has neither.
function snapshot() {
  return {
    a: getTeam('a'), b: getTeam('b'), playersA: chosen('a'), playersB: chosen('b'),
    keysA: [...state.keysA], keysB: [...state.keysB],
    matchError: valid(), template: state.template, templateError: state.templateError,
    includeCards: $('includeCards').checked, season3: isSeason3(), mlbb: mlbbMode, logos: state.logos,
    operatorScenes: mlbbMode || game === 'cs2' || !globalThis.oneshotEvent || Boolean(globalThis.oneshotEvent.seating),
    tournamentId: customTournament?.id || '', tournamentName: customTournament?.name || (isSeason3() ? WOMENS_CS2_NAME : ''),
    cameraFrame:selectedCameraFrame(),
    broadcasts: state.lan.broadcasts || LAN_DEFAULT_BROADCASTS,
    vdoOptions:state.webcamMode==='lan' ? { enabled:true, ...state.vdoOptions } : { enabled:false },
    veto: { ...state.veto, actions: [...state.veto.actions] }, pending: state.pending,
    schedule: state.schedule.filter(match => !match.unavailable), matchKey: state.matchKey,
    time: $('matchTime').value, stage: $('matchStage').value
  };
}
function notify() {
  if(cameraEditor && !editorPlayer())$('cameraDialog').close();
  document.dispatchEvent(new CustomEvent('oneshot:change'));
}
window.oneshotPanel = { snapshot, copy: text => copy(text), toast, showError, setVeto: next => setVeto(next),
  lan: () => ({ ...state.lan }), setLan, assignPlayer, seatLinks, sharedVenue, matchVenueBroadcast, activeVenueBroadcast,
  setVenueBroadcast: broadcast => {
    if (!venueBroadcasts.includes(broadcast)) return;
    const previousBroadcast = preferredBroadcast;
    preferredBroadcast = broadcast;
    writeStorage(venueBroadcastStore, broadcast);
    if (sharedVenue()) {
      // Load saved match for this broadcast or fall back to schedule-based.
      const savedMatchKey = state.broadcastMatches[broadcast];
      if (savedMatchKey) {
        const match = state.schedule.find(m => m.key === savedMatchKey && !m.unavailable);
        if (match) selectScheduledMatch(match);
      } else {
        const match = venueMatchForBroadcast(broadcast);
        if (match && match.key !== state.matchKey) selectScheduledMatch(match);
      }
      render();
    }
  },
  // The «Квалификации» tab matches FACEIT rooms to every sheet team, not only
  // the two picked for air. Read-only; stream IDs and rooms already applied.
  teams: () => state.teams.map(team => ({ name: team.name, players: team.players.map(player => ({
    key: player.key, nick: player.nick, id: player.id, room: player.room, password: player.password
  })) })),
  // lan.js registers the maker of self-contained cards (photos inside).
  setCardDocs: provider => { cardDocsProvider = provider; }, cardDocs: cardDocsNow };
let cardDocsProvider = null;
// Build cards from the same selection that supplies the camera sources.
async function cardDocsNow(s = snapshot()) {
  if (s.mlbb) return {};
  if (!s.includeCards || (!s.season3 && (!state.lan.on || !cardDocsProvider))) return {};
  const players = [[s.a, s.playersA], [s.b, s.playersB]].flatMap(([team, lineup]) =>
    lineup.filter(Boolean).map(p => ({ team: team.name, nick: p.nick, teamId: team.teamId, playerId: p.playerId })));
  if (!s.season3) return cardDocsProvider(players);
  const { season3CardDocs } = await import('./lan-event.js');
  return season3CardDocs(players);
}
// lan.js: another prefix is a new data source; edited teams keep the match,
// lineups and veto where they still fit, and a renamed team stays chosen.
function setLan(value) {
  const next = readLan({ ...value, on: EVENT_LAN });
  // With LAN off the prefix is only kept for later: the sheets match stays.
  const sameSource = next.on === state.lan.on && (!next.on || next.prefix === state.lan.prefix);
  if (sameSource && !getTeam('a')?.players.length) state.keysA = [];
  if (sameSource && !getTeam('b')?.players.length) state.keysB = [];
  for (const side of ['a', 'b']) {
    const id = state.lan.teams.find(t => t.name === state[side])?.id;
    const renamed = next.teams.find(t => t.id === id)?.name;
    if (renamed) state[side] = renamed;
  }
  state.lan = next;
  const stored = writeStorage(LAN_STORE, next);
  if (!sameSource) {
    state.teams = [];
    state.a = state.b = state.matchKey = '';
    state.keysA = [];
    state.keysB = [];
    resetVeto();
  }
  updateSourceLinks();
  refresh();
  return stored;
}
// The header opens the organizer's sheet (the schedule source), not the
// roster sheet: the panel is public and the rosters are ours to edit.
function updateSourceLinks() {
  $('sidebarSource').hidden = state.lan.on;
  const { scheduleId, scheduleGid, id, gid } = state.source;
  $('sidebarSource').href = `https://docs.google.com/spreadsheets/d/${
    scheduleGid ? scheduleId || id : id}/edit#gid=${scheduleGid || gid}`;
  document.dispatchEvent(new Event('oneshot:source'));
}
async function sheetRows(source, gid, range, signal, id = source.id, headers = '0') {
  const url = new URL(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq`);
  url.search = new URLSearchParams({
    gid, range, headers, tqx: 'out:json',
    _t: String(Date.now())
  });
  const response = await fetch(url, {
    credentials: 'omit', signal, cache: 'no-store'
  });
  if (!response.ok) {
    throw new Error(`Google Sheets недоступен (${response.status}).`);
  }
  return decodeGviz(await response.text());
}
function reconcileKeys(team, keys) {
  const available = new Set(team?.players.map(p => p.key));
  // Nobody of the saved lineup is left (a roster retyped for another event,
  // every nick replaced): start from the default five, not from five empty seats.
  // Seats the operator emptied on purpose stay empty.
  if (!keys.length || team && keys.some(Boolean) && !keys.some(key => available.has(key))) return venueLineup(team);
  const kept = keys.map(key => available.has(key) ? key : '');
  if (!venue?.slug?.startsWith('trudovye-rezervy')) return kept;
  const defaults = venueLineup(team);
  const used = new Set(kept.filter(Boolean));
  return Array.from({ length: LAN_SEATS }, (_, i) => kept[i] || (!used.has(defaults[i]) ? defaults[i] : ''));
}
function syncScheduledSelection() {
  // Keys include the start time. A correction in Sheets must also update a
  // selected/restored match, without changing teams, lineups or veto progress.
  let previous;
  try { previous = JSON.parse(state.matchKey); } catch { return; }
  if (!Array.isArray(previous) || previous.length !== 6 ||
      !previous.slice(0, 5).every(value => typeof value === 'string')) return;
  const [date, time, team1, team2, stage] = previous;
  const sameTeam = (a, b) => mlbbMode || isSeason3() ? personKey(a) === personKey(b) : a === b;
  if (!sameTeam(state.a, team1) || !sameTeam(state.b, team2)) return;
  const candidates = state.schedule.filter(match => !match.unavailable && match.date === date &&
    sameTeam(match.team1, team1) && sameTeam(match.team2, team2) && match.stage === stage);
  const match = candidates.find(match => match.key === state.matchKey) ||
    (candidates.length === 1 ? candidates[0] : null);
  if (!match) return;
  state.matchKey = match.key;
  // An operator's explicit time override stays in place.
  if ($('matchTime').value === time) $('matchTime').value = match.time;
}
async function loadTemplate() {
  if (templatePromise) return templatePromise;
  templatePromise = (async () => {
    const signal = AbortSignal.timeout(12000);
    try {
      const response = await fetch('/assets/obs-template.json', { signal });
      if (!response.ok) {
        throw new Error('Не загружен шаблон OBS. Попробуй обновить страницу.');
      }
      const template = await response.json();
      if (!Array.isArray(template.sources)) {
        throw new Error('Некорректный шаблон OBS.');
      }
      state.template = template;
      state.templateError = '';
    } catch (error) {
      state.templateError = signal.aborted || error.name === 'TimeoutError' ?
        'Шаблон OBS долго загружается. Нажми «Обновить» и повтори.' : error.message;
    } finally {
      templatePromise = null;
      renderOutput();
    }
  })();
  return templatePromise;
}
async function refresh() {
  const request = ++refreshId;
  controller?.abort();
  controller = new AbortController();
  const source = { ...state.source }, signal = controller.signal;
  const timer = setTimeout(() =>
    controller?.signal === signal &&
      controller.abort(new DOMException(
        'Таблица долго отвечает.', 'TimeoutError')), 20000);
  $('refreshBtn').disabled = true;
  $('refreshBtn').textContent = 'Обновляем…';
  showError('');
  if (!state.template) loadTemplate();
  try {
    // The organizer's default sheet: the playoffs tab comes along with the
    // group stage; it may be missing or empty without failing the schedule.
    const season3 = isSeason3(source);
    const scheduleId = source.scheduleId || source.id;
    const organizer = [DEFAULT_SOURCE, SEASON3_SOURCE, MLBB_SOURCE].find(event =>
      event.scheduleId === scheduleId && event.scheduleGid === source.scheduleGid);
    // LAN: the event's own teams and matches, no sheets.
    const lan = state.lan.on;
    const useMlbbCatalog = mlbbMode && !customTournament;
    const rosterRange = cc3 ? 'A1:L27' : customTournament ? 'A1:Z2000' : mlbbMode ? 'A6:R200' : season3 ? 'A7:R2000' : 'A1:L2000';
    const scheduleSlice = gid => cc3 ? 'A6:N22' : (customTournament?.blocks || (mlbbMode && !customTournament)) ? 'A6:Z500' :
      season3 ? scheduleRange(scheduleId, gid) : 'A1:Z500';
    const playoffsGid = source.playoffsGid || organizer?.playoffsGid;
    const [roster, schedule, playoffs, assets] = lan ? [
      { status: 'fulfilled', value: null }, { status: 'fulfilled', value: [] }, { status: 'fulfilled', value: [] }
    ] : await Promise.allSettled([
      sheetRows(source, source.gid, rosterRange, signal),
      source.scheduleGid ?
        // Header row as labels: the organizer's columns are found by name.
        sheetRows(source, source.scheduleGid, scheduleSlice(source.scheduleGid),
          signal, scheduleId, '1') :
        Promise.resolve([]),
      playoffsGid ? sheetRows(source, playoffsGid, scheduleSlice(playoffsGid),
        signal, scheduleId, '1') : Promise.resolve([]),
      source.assetsGid ? sheetRows(source, source.assetsGid, 'A1:C1000', signal) :
        useMlbbCatalog ? fetch('/assets/mlbb/portraits.json', { cache: 'no-store', signal }).then(response => {
          if (!response.ok) throw new Error('Каталог фото недоступен.');
          return response.json();
        }) : Promise.resolve([])
    ]);
    const seasonRows = season3 ? [schedule, playoffs].flatMap(tab => tab.value || []) : [];
    const tournamentRows = [schedule.value || [], playoffs.value || []];
    if (schedule.status === 'fulfilled' && playoffs.status === 'fulfilled') {
      schedule.value = [...schedule.value, ...playoffs.value];
    }
    if (request !== refreshId) return;
    if (roster.status !== 'fulfilled') throw roster.reason;
    let accessHint = '';
    if (mlbbMode || customTournament) {
      const teams = !customTournament || customTournament.blocks ? parseSeason3Roster(roster.value,{mlbb:!cc3}) :
        parseTeams(roster.value, { requireRoom: false });
      if (validMlbbSeed(mlbbSeed)) await connectMlbbCameras(teams,mlbbSeed);
      else {
        for (const team of teams) {
          team.room = team.password = '';
          for (const player of team.players) player.room = player.id = player.password = '';
        }
        accessHint = 'Для камер и OBS открой закрытую ссылку оператора турнира.';
      }
      if (request !== refreshId) return;
      if (customTournament && !cc3 && assets.status === 'fulfilled') {
        const { logos, portraits } = tournamentAssets(assets.value);
        state.logos = logos;
        state.portraitFiles = portraits;
      }
      if (useMlbbCatalog && assets.status === 'fulfilled') state.portraitFiles = assets.value;
      for (const team of teams) for (const player of team.players) {
        player.portraitFile = state.portraitFiles?.[cardKey(team.name,player.nick)] || '';
        if (customTournament && !cc3) player.customPortrait = true;
      }
      state.sheetTeams = teams;
    } else if (season3) {
      const teams = parseSeason3Roster(roster.value);
      const saved = season3Access;
      if (validateSeason3VdoAccess(saved) && teams.every(team => Object.hasOwn(saved, personKey(team.name)))) {
        const access = season3VdoAccess(teams, saved);
        if (!saveSeason3Access(access)) accessHint = season3LinkError || 'Ключи VDO подключены в этой вкладке. Браузер не разрешил их сохранить.';
      } else {
        accessHint = season3LinkError || SEASON3_ACCESS_HINT;
      }
      state.sheetTeams = teams;
    } else {
      state.sheetTeams = lan ? lanTeams(state.lan) : parseTeams(roster.value);
    }
    const skipped = state.sheetTeams.skipped || [];
    applyIds();
    const teams = state.teams;
    const names = teams.map(t => t.name);
    if (mlbbMode || customTournament) {
      if (schedule.status === 'fulfilled' && playoffs.status === 'fulfilled' || !state.schedule.length) {
        state.schedule = [...season3Schedule(tournamentRows[0],teams),...season3Schedule(tournamentRows[1],teams,'BO5')];
      }
    } else if (season3) {
      const complete = schedule.status === 'fulfilled' && playoffs.status === 'fulfilled';
      if (complete || !state.schedule.length) state.schedule = season3Schedule(seasonRows, teams);
    } else {
      state.schedule = lan ? lanSchedule(state.lan) : upcoming(schedule.status === 'fulfilled' ?
        parseSchedule(schedule.value) : state.schedule, names);
    }

    if (lan && names.length && venue?.slug?.startsWith('trudovye-rezervy') &&
        (!state.matchKey || !state.keysA.some(Boolean) && !state.keysB.some(Boolean))) {
      const match = venueMatchForBroadcast(Number(preferredBroadcast) || venueBroadcasts[0]);
      if (match) selectScheduledMatch(match);
    }

    if ((mlbbMode || customTournament) && !state.a && !state.b) {
      const firstToday = state.schedule.find(match => !match.unavailable && match.date === mskToday());
      const initial = firstToday || (cc3 && state.schedule.find(m => !m.unavailable));
      if (initial) selectScheduledMatch(initial);
    }
    const pair = state.a + '\n' + state.b;
    if (!names.includes(state.a)) {
      state.a = names[0];
      state.keysA = [];
    }
    if (!names.includes(state.b) || state.b === state.a) {
      state.b = names.find(n => n !== state.a) || '';
      state.keysB = [];
    }
    if (pair !== state.a + '\n' + state.b) resetVeto();
    state.keysA = reconcileKeys(getTeam('a'), state.keysA);
    state.keysB = reconcileKeys(getTeam('b'), state.keysB);
    syncScheduledSelection();
    state.lastSync = new Date();
    state.stale = false;
    render();
    const word = teams.length % 10 === 1 && teams.length % 100 !== 11 ? 'команда' :
      [2, 3, 4].includes(teams.length % 10) && ![12, 13, 14].includes(teams.length % 100) ? 'команды' : 'команд';
    $('syncTitle').textContent = lan ? `${teams.length} ${word} · ЛАН` :
      mlbbMode ? `MLBB · ${teams.length} ${word}` : `${teams.length} команд из таблицы`;
    $('syncDot').className = 'good';
    $('syncTime').textContent = lan ? 'команды и матчи — во вкладках «Команды» и «Матчи»' :
      'Обновлено ' + state.lastSync.toLocaleTimeString('ru-RU', {
        timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit'
      }) + ' МСК';
    if (schedule.status === 'fulfilled') {
      state.scheduleDay = scheduleDay(schedule.value);
    }
    renderScheduleDay();
    if (mlbbMode || customTournament) {
      const incomplete=schedule.status==='rejected' || playoffs.status==='rejected';
      showError([incomplete ? 'Часть расписания недоступна. Повтори обновление.' : '',
        assets.status === 'rejected' ? 'Вкладка материалов недоступна.' : '',accessHint].filter(Boolean).join(' '));
    } else if (season3) {
      const incomplete = schedule.status === 'rejected' || playoffs.status === 'rejected';
      showError([incomplete ? `Часть расписания ${WOMENS_CS2_NAME} недоступна. Нажми «Обновить», чтобы повторить запрос.` : '', accessHint]
        .filter(Boolean).join(' '));
    } else if (schedule.status === 'rejected') {
      showError('Составы загружены. Расписание недоступно — выбери команды, время и стадию вручную.');
    } else if (state.scheduleDay && state.scheduleDay !== mskToday()) {
      showError(`Расписание в таблице на ${state.scheduleDay}, а сегодня ${mskToday()} по МСК. Если для нового дня завели новый лист, укажи его GID в «Источник данных».`);
    } else if (skipped.length) {
      showError(`В составах пропущены строки (поправь ${lan ? 'во вкладке «Команды»' : 'в таблице'}): ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? ` и ещё ${skipped.length - 3}` : ''}.`);
    }
  } catch (error) {
    if (request !== refreshId) return;
    state.stale = true;
    $('syncDot').className = 'stale';
    $('syncTitle').textContent = state.teams.length ?
      'Данные требуют обновления' : state.lan.on ? 'Нет команд для ЛАН' : 'Нет связи с таблицей';
    showError(
      (signal.reason?.name === 'TimeoutError' ?
        'Google Sheets долго отвечает. Попробуй обновить ещё раз.' :
        error.message) +
      (state.lastSync ? ' Показаны ранее загруженные составы.' : '')
    );
    if (!state.teams.length) {
      $('teamGrid').innerHTML =
        (state.lan.on ? '<div class="empty-panel">Добавь команды во вкладке «Команды»: название, логотип и игроков прямо в карточке.</div>' :
        '<div class="empty-panel">Не удалось загрузить составы. Проверь источник и доступ на просмотр по ссылке, затем обнови данные.</div>');
    }
    renderOutput();
    renderVeto();
  } finally {
    clearTimeout(timer);
    if (request === refreshId) {
      $('refreshBtn').disabled = false;
      $('refreshBtn').textContent = '↻ Обновить';
    }
  }
}

function mskToday(days = 0) {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit'
  }).format(new Date(Date.now() + days * 86400000));
}
// Matches of teams in the rosters; dated ones from today (MSK) on, so a
// finished day drops out and the next days are ready in advance.
function upcoming(schedule, names) {
  const day = date => Number(date.slice(3, 5)) * 100 + Number(date.slice(0, 2));
  const today = day(mskToday());
  return schedule.map(m => rosterMatch(m, names))
    .filter(m => m && (!m.date || day(m.date) >= today));
}
function dayLabel(date) {
  return date === mskToday() ? `${date} · сегодня` :
    date === mskToday(1) ? `${date} · завтра` : date;
}
// Each tournament's catalog maps team names to files in the same folder.
async function loadLogos() {
  try {
    const response = await (mlbbMode ? fetch('/assets/mlbb/logos/logos.json') : fetch('/assets/teams/teams.json'));
    if (!response.ok) return;
    const logos = await response.json();
    state.logos = Object.fromEntries(Object.entries(logos).filter(([, file]) =>
      typeof file === 'string' && /^[\w.-]+\.(png|jpe?g|webp|svg)$/i.test(file))
      .map(([name, file]) => mlbbMode ? [personKey(name), `/assets/mlbb/logos/${file}`] : [name, `/assets/teams/${file}`]));
    if (state.teams.length) render();
  } catch { /* No logos: cards keep the A/B badge. */ }
}
function renderScheduleDay() {
  $('scheduleLabel').textContent = customTournament ? `${customTournament.name} · все матчи` : mlbbMode ? 'MLBB · все матчи' : isSeason3() ? `${WOMENS_CS2_NAME} · все матчи` :
    state.lan.on ? 'Матч из вкладки «Матчи»' : 'Матч по расписанию' +
    (state.scheduleDay ? ` · ${state.scheduleDay}` : '');
}
function cameraRoster(team) {
  return team.players.filter(player => player.role !== 'Тренер' && player.id && player.room);
}
// Images come from veto.oneshot.su; if a file is missing, show no broken icon.
function dropBrokenImage(img) {
  if (img.complete && !img.naturalWidth) img.remove();
  else img.addEventListener('error', () => img.remove(), { once: true });
}

let venueAirLinks = new Map();
function renderVenueAirCameras() {
  const section = $('venueAirCameras');
  if (!section) return;
  const links = venueRows.length && sharedVenue() ? seatLinks() : [];
  section.hidden = !links.length;
  if (!links.length) return;
  venueAirLinks = new Map(links.map(link => [link.pc, link]));
  const mapUrl = `/pc${game && pageEvent?.slug ? `?game=${encodeURIComponent(game)}&event=${encodeURIComponent(pageEvent.slug)}` : ''}`;
  section.innerHTML = `<div class="venue-air-head"><div><span class="eyebrow">ПОСТОЯННЫЕ ССЫЛКИ</span><h2>Вебки · трансляция ${activeVenueBroadcast()}</h2><p>ПК включают отправку один раз. Нажми «Смотреть», чтобы проверить живое изображение.</p></div><a class="button small" href="${mapUrl}" target="_blank" rel="noopener">Карта всех 30 ПК</a></div><div class="venue-air-grid">` +
    links.map(link => `<article class="venue-air-card"><div><strong>ПК ${link.pc}</strong><span>${escapeHtml(link.seat)} · ${escapeHtml(link.room)}</span></div><code>${escapeHtml(link.push.replace(/^https:\/\//, ''))}</code><div class="venue-air-actions"><button class="button small" type="button" data-air-preview="${link.pc}">Смотреть</button><button class="button small" type="button" data-air-copy="${link.pc}">Скопировать</button></div></article>`).join('') +
    '</div>';
}
const venueAir = $('venueAirCameras');
venueAir?.addEventListener('click', event => {
  const preview = event.target.closest('[data-air-preview]');
  const copyButton = event.target.closest('[data-air-copy]');
  const pc = Number(preview?.dataset.airPreview || copyButton?.dataset.airCopy);
  const link = venueAirLinks.get(pc);
  if (!link) return;
  if (copyButton) return copy(link.push);
  const dialog = $('venueAirPreview');
  const iframe = document.createElement('iframe');
  iframe.title = `Вебка ПК ${pc}`;
  iframe.allow = 'autoplay';
  iframe.referrerPolicy = 'no-referrer';
  iframe.src = link.view + '&noaudio';
  $('venueAirPreviewHeading').textContent = `Вебка ПК ${pc}`;
  $('venueAirPreviewPlace').textContent = `${link.seat} · ${link.room}`;
  $('venueAirPreviewStage').replaceChildren(iframe);
  dialog.showModal();
});
$('venueAirPreviewClose')?.addEventListener('click', () => $('venueAirPreview').close());
$('venueAirPreview')?.addEventListener('close', () => $('venueAirPreviewStage').replaceChildren());

function render() {
  // Roster controls are rebuilt together; preserve the keyboard's position.
  const active = document.activeElement;
  const focusId = $('teamGrid').contains(active) ? active.id : '';
  const focusPlayer = active?.dataset.player;
  const focusSlot = active?.dataset.slot;
  const option = m => `<option value="${escapeHtml(m.key)}"${m.unavailable ? ' disabled' : ''}>${escapeHtml(
    [m.time || (mlbbMode || isSeason3() ? 'Время уточняется' : ''), m.stage,
      `${m.team1 || 'Уточняется'} vs ${m.team2 || 'Уточняется'}`,
      m.unavailable && m.team1 && m.team2 ? 'Составы уточняются' : ''].filter(Boolean).join(' · ')
  )}</option>`;
  const days = [...new Set(state.schedule.map(m => m.date))];
  $('matchSelect').innerHTML =
    '<option value="">Выбери команды вручную</option>' +
    (days.some(Boolean) ? days.map(date =>
      `<optgroup label="${escapeHtml(dayLabel(date))}">${state.schedule
        .filter(m => m.date === date).map(option).join('')}</optgroup>`).join('') :
      state.schedule.map(option).join(''));
  // A match that left the list (past midnight, the organizer edited it,
  // the schedule is down) keeps its veto: only the select shows «вручную».
  const listed = state.schedule.find(m => m.key === state.matchKey && !m.unavailable);
  if (listed && (listed.team1 !== state.a || listed.team2 !== state.b)) state.matchKey = '';
  $('matchSelect').value = listed && state.matchKey ? state.matchKey : '';
  if (venueBroadcasts.length) $('airBroadcast').value = String(activeVenueBroadcast());

  $('teamGrid').innerHTML = ['a', 'b'].map((side, index) => {
    const team = getTeam(side);
    if (!team) return '<div class="empty-panel">Команда не выбрана</div>';
    const keys = state[side === 'a' ? 'keysA' : 'keysB'];
    const eligible = lineupCandidates(team);
    const unseated = state.lan.on ? eligible.filter(player => !keys.includes(player.key)) : [];
    const logo = state.logos[mlbbMode || (customTournament && !cc3) ? personKey(team.name) : team.name];
    return `<article class="team-card">
      <div class="card-top">
        ${state.lan.on ? `<div class="team-letter" data-lan-logo="${escapeHtml(team.teamId)}">${index ? 'B' : 'A'}</div>` : logo ?
          `<span class="team-logo"><img src="${escapeHtml(logo)}"
            alt="" width="34" height="34"></span>` :
          `<div class="team-letter">${index ? 'B' : 'A'}</div>`}
        <div class="team-heading">
          <label for="team-${side}">${index ? 'ВТОРАЯ' : 'ПЕРВАЯ'} КОМАНДА</label>
          <select id="team-${side}" data-team="${side}">
            ${state.teams.map(t => `<option
              ${t.name === team.name ? 'selected' : ''}
              value="${escapeHtml(t.name)}">${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>
        <span class="slot-caption">${index ? '06–10' : '01–05'}</span>
      </div>
      <div class="camera-list">${Array.from({ length: 5 }, (_, i) => {
        const player = team.players.find(p => p.key === keys[i]);
        const cameraReady = player && (!(mlbbMode || customTournament || isSeason3()) || player.room && player.id);
        return `<div class="player-row" draggable="true" data-drag-side="${side}" data-drag-slot="${i}">
          <span class="slot-number">${String(index * 5 + i + 1).padStart(2, '0')}</span>
          ${state.lan.on && player?.playerId ? `<canvas class="air-player-photo" data-lan-player-photo="${escapeHtml(player.playerId)}" data-lan-player-nick="${escapeHtml(player.nick)}" width="64" height="64" hidden aria-label="${escapeHtml(player.nick)}"></canvas>` : ''}
          <div class="player-info">
            <select data-player="${side}" data-slot="${i}" aria-label="Игрок ${index * 5 + i + 1}">
              <option value="">Выбери игрока</option>
              ${eligible.map(p => `<option
                value="${escapeHtml(p.key)}"
                ${p.key === keys[i] ? 'selected' : ''}
                ${keys.includes(p.key) && p.key !== keys[i] ? 'disabled' : ''}
              >${escapeHtml(p.nick + roleSuffix(p))}</option>`).join('')}
            </select>
            <span class="player-subline">${player ?
              (player.pc ? `<b class="seat-id">ПК ${player.pc} · ${escapeHtml(player.room)} · ${player.seat}</b> · ` :
                player.seat ? `<b class="seat-id">Место ${player.seat}</b> · ` : '') +
              (venue?.slug?.startsWith('trudovye-rezervy') && player.slot === 0 ? '<b>место уточнить</b> · ' : '') +
              (player.gameRole ? `<b>${escapeHtml(player.gameRole)}</b> · ` : '') +
              (player.sheetId ? `<b class="new-id">${player.manualId ? 'Свой ID' : 'Новый ID'}</b> <button type="button" class="link-button"
                data-unregen="${side}" data-slot="${i}"
                title="Вернуть ID из таблицы (${escapeHtml(player.sheetId)})">вернуть</button> · ` : '') +
              (cameraReady && cc3 ? '<button type="button" class="link-button cam-code" data-camera-code="'+side+'" data-slot="'+i+'">Код вебки</button>' :
               cameraReady ? escapeHtml(state.lan.on && player.rowRoom ? pushUrl(player).replace(/^https:\/\//, '') : viewUrl(player)) : 'Открой закрытую ссылку оператора') :
              'Место не заполнено'}</span>
            <button class="link-button camera-adjust" type="button" id="camera-${side}-${i}" data-camera="${side}" data-slot="${i}" ${!cameraReady ? 'disabled' : ''}>${state.lan.on && player?.rowRoom ? 'Смотреть и настроить' : 'Кадр'}${player?.camera?.rotation ? ' · '+player.camera.rotation+'°' : ''}</button>
          </div>
          ${state.lan.on || mlbbMode || customTournament ? '' : `<button class="copy-icon regen-icon${state.regenAsk === `${side}${i}` ? ' asking' : ''}"
            id="regen-${side}-${i}" type="button" data-regen="${side}" data-slot="${i}"
            aria-label="${state.regenAsk === `${side}${i}` ?
              `Нажми ещё раз: новая ссылка для ${player ? escapeHtml(player.nick) : ''}` :
              `Новая ссылка игроку ${player ? escapeHtml(player.nick) : ''}`}"
            title="${state.regenAsk === `${side}${i}` ? 'Нажми ещё раз — сделать новую ссылку' :
              'Новая ссылка игроку (если старая утекла)'}" ${!cameraReady ? 'disabled' : ''}
            >${state.regenAsk === `${side}${i}` ? '✓?' : '↻'}</button>
          <button class="copy-icon setid-icon" type="button" data-setid="${side}" data-slot="${i}"
            aria-label="Указать ID потока вручную ${player ? escapeHtml(player.nick) : ''}"
            title="Указать ID вручную (игрок зашёл по другой ссылке)" ${!cameraReady ? 'disabled' : ''}>✎</button>`}
          <button class="give-button" type="button" data-give="${side}" data-slot="${i}"
            aria-label="Скопировать ссылку игроку ${player ? escapeHtml(player.nick) : ''}"
            title="${state.lan.on ? 'Скопировать PUSH-ссылку места' : 'Скопировать PUSH-ссылку, чтобы отдать игроку'}" ${!cameraReady ? 'disabled' : ''}>${state.lan.on ? 'Ссылка места' : 'Игроку'}</button>
          <button class="copy-icon" data-view="${side}" data-slot="${i}"
            aria-label="Скопировать VIEW ${player ? escapeHtml(player.nick) : ''}"
            title="Копировать VIEW" ${!cameraReady ? 'disabled' : ''}>⧉</button>
        </div>`;
      }).join('')}</div>
      ${unseated.length ? `<div class="lan-unseated">
        <h3>Игроки без места</h3>
        <ul>${unseated.map(player => `<li>${escapeHtml(player.nick)}</li>`).join('')}</ul>
      </div>` : ''}
      <div class="card-actions">
        <button class="text-button team-copy" data-copy-team="${side}"
          ${validatePlayers(chosen(side)) ? 'disabled' : ''}><span aria-hidden="true">⧉</span> Копировать ссылки команды</button>
        ${mlbbMode || customTournament ? `<button class="text-button" type="button" data-copy-roster="${side}"
          title="Копировать ссылки основы и запасных" ${cameraRoster(team).length ? '' : 'disabled'}>Весь состав</button>` : ''}
        <div class="card-bottom">
          <button class="text-button roster-action" data-reset="${side}"
            title="${state.lan.on ? 'Первые пять из состава команды' : 'Восстановить порядок из таблицы'}" aria-label="Восстановить порядок ${escapeHtml(team.name)}">↻</button>
          ${team.room ? `<a class="text-button" target="_blank" rel="noreferrer"
            title="Открыть комнату директора" aria-label="Директор ${escapeHtml(team.name)}"
            href="${escapeHtml(directorUrl(team))}">Директорка ↗</a>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');

  $('teamGrid').querySelectorAll('[data-team]').forEach(el =>
    el.addEventListener('change', () => {
      const side = el.dataset.team;
      state[side] = el.value;
      state[side === 'a' ? 'keysA' : 'keysB'] = defaultLineup(getTeam(side));
      state.matchKey = '';
      resetVeto();
      render();
    }));
  $('teamGrid').querySelectorAll('.player-row[draggable=\"true\"]').forEach(row => {
    row.addEventListener('dragstart', event => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `${row.dataset.dragSide}:${row.dataset.dragSlot}`);
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', event => { event.preventDefault(); row.classList.add('drag-over'); });
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
    row.addEventListener('drop', event => {
      event.preventDefault(); row.classList.remove('drag-over');
      const [fromSide, fromSlot] = event.dataTransfer.getData('text/plain').split(':');
      if (fromSide !== row.dataset.dragSide || fromSlot === row.dataset.dragSlot) return;
      const keys = state[fromSide === 'a' ? 'keysA' : 'keysB'];
      [keys[Number(fromSlot)], keys[Number(row.dataset.dragSlot)]] = [keys[Number(row.dataset.dragSlot)], keys[Number(fromSlot)]];
      render();
      toast('Порядок вебок изменён.');
    });
  });
  $('teamGrid').querySelectorAll('[data-player]').forEach(el =>
    el.addEventListener('change', () => assignPlayer(el.dataset.player, Number(el.dataset.slot), el.value)));
  $('teamGrid').querySelectorAll('[data-reset]').forEach(el =>
    el.addEventListener('click', () => {
      const side = el.dataset.reset;
      state[side === 'a' ? 'keysA' : 'keysB'] = defaultLineup(getTeam(side));
      render();
      toast('Порядок восстановлен из таблицы');
    }));
  // Two clicks: the first arms the button for 4 s, the second makes the link.
  $('teamGrid').querySelectorAll('[data-regen]').forEach(el =>
    el.addEventListener('click', () => {
      const id = el.dataset.regen + el.dataset.slot;
      clearTimeout(regenTimer);
      if (state.regenAsk !== id) {
        state.regenAsk = id;
        regenTimer = setTimeout(() => { state.regenAsk = ''; render(); }, 4000);
        return render();
      }
      state.regenAsk = '';
      regenerate(el.dataset.regen, Number(el.dataset.slot));
    }));
  $('teamGrid').querySelectorAll('[data-camera-code]').forEach(el =>
    el.addEventListener('click', async () => {
      const player = chosen(el.dataset.cameraCode)[Number(el.dataset.slot)];
      if (!player) return;
      const dialog = $('camCodeDialog');
      const code = $('camCodeValue');
      const request = Symbol();
      dialog.requestId = request;
      $('camCodePlayer').textContent = player.nick;
      $('camCodeHost').textContent = location.host+'/cam';
      code.textContent = 'Получаю код…';
      $('camCodeCopy').disabled = true;
      dialog.showModal();
      try {
        const {issueCameraCode} = await import('./assets/camera-code.js');
        const value = await issueCameraCode(player);
        if (dialog.requestId !== request) return;
        code.textContent = value.replaceAll('-', ' ');
        $('camCodeCopy').disabled = false;
        $('camCodeCopy').onclick = () => copy(player.nick+' · '+location.origin+'/cam\n'+code.textContent);
      } catch {
        if (dialog.requestId === request) code.textContent = 'Код недоступен. Отправь ссылку кнопкой «Игроку».';
      }
    }));
  // «Игроку»: this player's own line with the PUSH link, ready for a DM.
  $('teamGrid').querySelectorAll('[data-give]').forEach(el =>
    el.addEventListener('click', async () => {
      const player = chosen(el.dataset.give)[Number(el.dataset.slot)];
      if (player) {
        await copy(playerLine(player, camOrigin()));
        toast(`Ссылка для ${player.nick} скопирована — отправь игроку.`);
      }
    }));
  $('teamGrid').querySelectorAll('[data-setid]').forEach(el =>
    el.addEventListener('click', () => setStreamId(el.dataset.setid, Number(el.dataset.slot))));
  $('teamGrid').querySelectorAll('[data-camera]').forEach(el =>
    el.addEventListener('click', () => openCamera(el.dataset.camera,Number(el.dataset.slot))));
  $('teamGrid').querySelectorAll('[data-unregen]').forEach(el =>
    el.addEventListener('click', () => unregenerate(el.dataset.unregen, Number(el.dataset.slot))));
  $('teamGrid').querySelectorAll('[data-view]').forEach(el =>
    el.addEventListener('click', () => {
      const player = chosen(el.dataset.view)[Number(el.dataset.slot)];
      if (player) copy(viewUrl(player));
    }));
  $('teamGrid').querySelectorAll('[data-copy-team]').forEach(el =>
    el.addEventListener('click', () => {
      const side = el.dataset.copyTeam, players = chosen(side);
      const error = validatePlayers(players);
      if (error) return toast(error);
      copy(playerText(getTeam(side), players, camOrigin()));
    }));
  $('teamGrid').querySelectorAll('[data-copy-roster]').forEach(el =>
    el.addEventListener('click', () => {
      const team = getTeam(el.dataset.copyRoster);
      if (team) copy(playerText(team, cameraRoster(team), camOrigin()));
    }));
  $('teamGrid').querySelectorAll('.team-logo img').forEach(dropBrokenImage);
  renderVenueAirCameras();
  renderOutput();
  renderVeto();
  persist();
  const focusTarget = focusId ? document.getElementById(focusId) :
    ['a', 'b'].includes(focusPlayer) && /^[0-4]$/.test(focusSlot || '') ?
      $('teamGrid').querySelector(`[data-player="${focusPlayer}"][data-slot="${focusSlot}"]`) : null;
  focusTarget?.focus({ preventScroll: true });
}

const camLinks = $('camLinks');
function camOrigin() {
  return camLinks?.checked ? location.origin : null;
}
if (camLinks && /^https?:$/.test(location.protocol) && document.querySelector('script[src="/app.js"]')) {
  $('camLinkOption').hidden = false;
  camLinks.checked = readStorage('oneshot-cam-links') ?? cc3;
  camLinks.addEventListener('change', () => {
    writeStorage('oneshot-cam-links', camLinks.checked);
    renderOutput();
  });
}

function renderOutput() {
  const error = valid();
  const metadataError =
    validateMetadata($('matchTime').value, $('matchStage').value);
  $('downloadBtn').disabled = state.exporting || !!error || !!metadataError || !state.template;
  $('povExportBtn').disabled = !!error || !!metadataError;
  $('exportRecovery').disabled = $('downloadBtn').disabled;
  $('copyAllBtn').disabled = !!error;
  $('swapBtn').disabled = !getTeam('a') || !getTeam('b');
  $('exportHint').textContent =
    error || metadataError || state.templateError ||
    (!state.template ? 'Загружаем шаблон OBS…' :
      `${state.stale ? 'По ранее загруженным данным. ' : ''}1–5: ${state.a} · 6–10: ${state.b}`);
  $('filenamePreview').textContent =
    !error && !metadataError ?
      safeFilename(state.a, state.b,
        $('matchTime').value, $('matchStage').value) : '';
  const playersTab = state.tab === 'players';
  for (const [id, selected] of [
    ['tabObserver', !playersTab], ['tabPlayers', playersTab]
  ]) {
    $(id).classList.toggle('selected', selected);
    $(id).setAttribute('aria-selected', String(selected));
    $(id).tabIndex = selected ? 0 : -1;
  }
  $('outputPanel').setAttribute('aria-labelledby',
    playersTab ? 'tabPlayers' : 'tabObserver');
  $('previewLabel').textContent = playersTab ?
    'Команда, жирный ник и отдельная PUSH-ссылка' :
    'Порядок слотов 1–10: команда и ник, без ссылок';
  $('output').value = error ? '' : playersTab ?
    playerText(getTeam('a'), chosen('a'), camOrigin()) + '\n\n' +
      playerText(getTeam('b'), chosen('b'), camOrigin()) :
    observerText(getTeam('a'), getTeam('b'), chosen('a'), chosen('b'));
  $('copyFoot').textContent = playersTab ?
    'Только выбранные игроки. Ссылки директора сюда не попадают.' :
    'Порядок совпадает со сценами «Игрок 1–10» в JSON для OBS.';
  notify();
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Скопировано в буфер обмена');
    return;
  } catch { /* Continue with the same payload. */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  let ok = false;
  try { ok = document.execCommand('copy'); }
  catch { /* Manual fallback below. */ }
  finally { field.remove(); }
  if (ok) return toast('Скопировано');
  $('manualCopy').value = text;
  if (!$('copyDialog').open) $('copyDialog').showModal();
  $('manualCopy').focus();
  $('manualCopy').select();
}

let vetoPresentation = { match: '', count: 0, revealAt: 0, timer: null };
// The veto resets only when someone picks other teams or another match
// (resetVeto); refreshing, midnight or schedule edits never wipe it.
function resetVeto() {
  state.veto = { format: state.veto.format, first: state.veto.first, actions: [], matchKey: '' };
  state.pending = null;
}
// ⇄ only relabels the sides: every move keeps its real team.
function swapVeto() {
  state.veto = {
    ...state.veto, first: 1 - state.veto.first,
    actions: state.veto.actions.map(a => ({ ...a, team: 1 - a.team }))
  };
}
function renderVeto() {
  const identity = JSON.stringify([state.a, state.b]);
  const { actions, format, first } = state.veto;
  const ready = !!getTeam('a') && !!getTeam('b') && state.a !== state.b;
  const finished = actions.length === 6;
  if (vetoPresentation.match === identity && vetoPresentation.count < 6 && finished) {
    vetoPresentation.revealAt = performance.now() + 1500;
    clearTimeout(vetoPresentation.timer);
    vetoPresentation.timer = setTimeout(renderVeto, 1500);
  } else if (vetoPresentation.match !== identity || !finished) {
    clearTimeout(vetoPresentation.timer);
    vetoPresentation.revealAt = 0;
  }
  vetoPresentation.match = identity;
  vetoPresentation.count = actions.length;
  const showDecider = finished && performance.now() >= vetoPresentation.revealAt;
  $('vetoFormat').value = format;
  $('vetoFormat').disabled = actions.length > 0 || !!state.pending;
  $('vetoFirst').innerHTML =
    [state.a || 'Первая команда', state.b || 'Вторая команда']
      .map((name, index) =>
        `<option value="${index}">${escapeHtml(name)}</option>`).join('');
  $('vetoFirst').value = String(first);
  $('vetoFirst').disabled = !ready || actions.length > 0 || !!state.pending;

  const team = (first + actions.length) % 2;
  const teams = [state.a, state.b];
  const type = VETO_RULES[format][actions.length];
  $('vetoStatus').textContent = !ready ?
    'Выбери две разные команды.' :
    state.pending ? `Выбери сторону для ${teams[1 - team]} на ${state.pending}.` :
    finished ? 'Вето завершено. Текст готов для HLTV.' :
    `Ход ${actions.length + 1}/6 · ${teams[team]} · ${type === 'pick' ?
      'PICK — выбирает карту' : 'BAN — убирает карту'}`;
  $('sideChoice').hidden = !state.pending;
  $('sideLabel').textContent = state.pending ?
    `${teams[1 - team]} начинает на ${state.pending}:` : '';

  const selectedMaps = [...actions.map(action => action.map), ...(state.pending ? [state.pending] : [])];
  const orderedMaps = [...selectedMaps, ...MAP_POOL.filter(map => !selectedMaps.includes(map))];
  $('mapGrid').innerHTML = orderedMaps.map(map => {
    const actionIndex = actions.findIndex(action => action.map === map);
    const action = actions[actionIndex];
    const pending = state.pending === map;
    const leftover = showDecider && !action;
    const turn = action ? actionIndex + 1 : pending ? actions.length + 1 : leftover ? 7 : null;
    const role = action?.type || (pending ? 'pick' : leftover ? 'leftover' : '');
    const owner = action ? teams[action.team] : pending ? teams[team] : '';
    const label = action ?
      `${action.type === 'pick' ? 'PICK' : 'BAN'} · ${teams[action.team]}${action.type === 'pick' ?
        ` · ${teams[1 - action.team]} ${action.side}` : ''}` :
      pending ? `PICK · ${owner} · сторону выбирает ${teams[1 - team]}` :
      leftover ? 'DECIDER · was left over' : 'Выбрать карту';
    const status = action ? action.type === 'pick' ? '✓ Пик' : '⊘ Бан' :
      leftover ? '— Решающая' : pending ? '✓ Пик · сторона…' : 'Выбрать';
    const turnLabel = role === 'leftover' ? 'DECIDER' : role.toUpperCase();
    return `<button
      class="map-card ${role} ${pending ? 'pending' : ''}"
      data-map="${map}"
      ${!ready || !!action || finished || !!state.pending ? 'disabled' : ''}
      aria-label="${escapeHtml(map + ': ' + label)}">
      <img src="/assets/maps/${map}.jpg" alt="" loading="lazy" width="960" height="180">
      ${turn ? `<span class="map-turn">${String(turn).padStart(2, '0')} · ${turnLabel}</span>` : ''}
      <span class="map-name">${map}</span>
      ${owner ? `<span class="map-team" title="${escapeHtml(owner)}">${escapeHtml(owner)}</span>` : ''}
      <span class="map-action" title="${escapeHtml(label)}">${status}</span>
    </button>`;
  }).join('');
  $('mapGrid').querySelectorAll('img').forEach(dropBrokenImage);
  $('mapGrid').querySelectorAll('[data-map]').forEach(el =>
    el.addEventListener('click', () => {
      if (VETO_RULES[state.veto.format][state.veto.actions.length] === 'pick') {
        state.pending = el.dataset.map;
        renderVeto();
        $('chooseCT').focus();
      } else commitVeto(el.dataset.map);
    }));
  $('vetoOutput').value =
    ready ? vetoText(teams, actions, format, first) : '';
  $('vetoHint').textContent = finished ?
    'Команды и 7 строк вето' :
    'Неполное вето — текст обновляется после каждого хода.';
  $('copyVeto').disabled = !ready || actions.length === 0 || !!state.pending;
  $('vetoUndo').disabled = !state.pending && actions.length === 0;
  $('vetoReset').disabled = !state.pending && actions.length === 0;
  notify();
}
function commitVeto(map, side) {
  try {
    state.veto.actions = appendVeto(state.veto.actions,
      state.veto.format, state.veto.first, map, side);
    state.pending = null;
    renderVeto();
    persist();
    // The map buttons were re-rendered; keep keyboard users on the grid.
    ($('mapGrid').querySelector('button:not(:disabled)') || $('copyVeto'))
      .focus({ preventScroll: true });
    if (state.veto.actions.length === 6 && $('autoCopyVeto').checked) {
      copy($('vetoOutput').value);
    }
  } catch (error) { toast(error.message); }
}
// The site's captains' room (live.js) writes the captains' moves here, in the
// panel's team order; pending is the map of a pick waiting for its side.
function setVeto({ format, first, actions, pending = null }) {
  const left = validateVeto(actions, format, first);
  if (pending !== null && (!left.includes(pending) || VETO_RULES[format][actions.length] !== 'pick')) {
    throw new Error('Некорректное вето.');
  }
  state.veto = { ...state.veto, format, first, actions: actions.map(a => ({ ...a })) };
  state.pending = pending;
  renderVeto();
  persist();
}

$('chooseCT').addEventListener('click', () => {
  if (state.pending) commitVeto(state.pending, 'CT');
});
$('chooseT').addEventListener('click', () => {
  if (state.pending) commitVeto(state.pending, 'T');
});
$('cancelSide').addEventListener('click', () => {
  state.pending = null;
  renderVeto();
});
$('vetoUndo').addEventListener('click', () => {
  if (state.pending) state.pending = null;
  else state.veto.actions.pop();
  renderVeto();
  persist();
});
$('vetoReset').addEventListener('click', () => {
  if (confirm('Сбросить текущее вето?')) {
    state.veto.actions = [];
    state.pending = null;
    renderVeto();
    persist();
  }
});
$('vetoFormat').addEventListener('change', () => {
  state.veto.format = $('vetoFormat').value;
  renderVeto();
  persist();
});
$('vetoFirst').addEventListener('change', () => {
  state.veto.first = Number($('vetoFirst').value);
  renderVeto();
  persist();
});
$('copyVeto').addEventListener('click', () => copy($('vetoOutput').value));
$('refreshBtn').addEventListener('click', refresh);
$('swapBtn').addEventListener('click', () => {
  [state.a, state.b] = [state.b, state.a];
  [state.keysA, state.keysB] = [state.keysB, state.keysA];
  state.matchKey = '';
  swapVeto();
  render();
  toast('Команды поменялись сторонами');
});
function selectScheduledMatch(match) {
  if (isSeason3() && match && match.key !== state.matchKey) resetVeto();
  // In shared venue mode, store match per broadcast.
  if (sharedVenue() && match) {
    state.broadcastMatches[activeVenueBroadcast()] = match.key;
  }
  state.matchKey = match?.key || '';
  if (match && (match.team1 !== state.a || match.team2 !== state.b)) resetVeto();
  if (match) {
    state.a = match.team1;
    state.b = match.team2;
    state.keysA = venueLineup(getTeam('a'));
    state.keysB = venueLineup(getTeam('b'));
    $('matchTime').value = match.time;
    $('matchStage').value = match.stage;
    // An event's match says its format; a veto already begun keeps its own.
    if (match.format && VETO_RULES[match.format] && !state.veto.actions.length) state.veto.format = match.format;
  }
}
$('matchSelect').addEventListener('change', () => {
  const match = state.schedule.find(m => m.key === $('matchSelect').value && !m.unavailable);
  selectScheduledMatch(match);
  render();
});
for (const id of ['matchTime', 'matchStage']) {
  $(id).addEventListener('input', () => { renderOutput(); persist(); });
}
for (const [id, tab] of [
  ['tabObserver', 'observer'], ['tabPlayers', 'players']
]) {
  $(id).addEventListener('click', () => {
    state.tab = tab;
    renderOutput();
    persist();
  });
  $(id).addEventListener('keydown', event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 'tabObserver' :
        event.key === 'End' ? 'tabPlayers' :
        id === 'tabObserver' ? 'tabPlayers' : 'tabObserver';
      $(next).click();
      $(next).focus();
    }
  });
}
$('copyAllBtn').addEventListener('click', () => copy($('output').value));
async function exportObsFile() {
  const s = snapshot();
  const filename = safeFilename(s.a.name, s.b.name, s.time, s.stage);
  const data = buildObs(s.template, s.a, s.b, s.keysA, s.keysB, undefined, {
    includeCards: s.includeCards, cameraFrame: s.cameraFrame, fullSource: true, vdoOptions: s.vdoOptions, cardDocs: await cardDocsNow(s), mlbb:s.mlbb,
    operatorScenes: s.operatorScenes,
    ...(/^https?:$/.test(location.protocol) ? { cardBase: location.origin } : {})
  });
  return { filename, text: JSON.stringify(data, null, 2) + '\n' };
}
function directDownload(file) {
  const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
let exportFile = null;
async function resolvePovPlayers(players) {
  const unresolved = players.map(player => ({ ...player, steamid64: '', steamidStatus: 'unresolved' }));
  try {
    const response = await fetch('/api/cs2-roster', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error(`roster ${response.status}`);
    const rows = (await response.json()).players || [];
    for (const player of unresolved) {
      // Canonical identity (personKey): case, spaces, punctuation and accents
      // do not count — same rule as photos, logos and HLTV matching.
      const matches = rows.filter(row => personKey(row.nick) === personKey(player.nickname) &&
        (!String(row.team || '').trim() || personKey(row.team) === personKey(player.team)));
      const ids = [...new Set(matches.map(row => row.steamid64).filter(id => /^7656119\d{10}$/.test(String(id))))];
      if (ids.length === 1) {
        player.steamid64 = ids[0];
        player.steamidSource = matches[0].source || 'cs2-journal';
        player.steamidStatus = 'resolved';
      } else if (ids.length > 1) player.steamidStatus = 'ambiguous';
    }
  } catch { /* export remains available, with explicit unresolved metadata */ }
  return unresolved;
}
$('povExportBtn').addEventListener('click', async () => {
  try {
    const players = await resolvePovPlayers(['a', 'b'].flatMap(side => chosen(side).map(player => ({
      nickname: player.nick,
      team: state[side],
      vdo: viewUrl(player)
    }))));
    const match = state.schedule.find(item => item.key === state.matchKey);
    const document = {
      preset: 'oneshot-pov', version: 1,
      match: {
        team1: state.a, team2: state.b,
        time: $('matchTime').value, stage: $('matchStage').value,
        ...(match?.date ? { date: match.date } : {}),
        ...(match?.group ? { group: match.group } : {}),
        ...(match?.format ? { format: match.format } : {})
      },
      players
    };
    directDownload({
      filename: safeFilename(state.a, state.b, $('matchTime').value, $('matchStage').value)
        .replace(/\.json$/i, '-pov.json'),
      text: JSON.stringify(document, null, 2) + '\n'
    });
  } catch (error) { showError(error.message); }
});
$('downloadBtn').addEventListener('click', async () => {
  if (state.exporting) return;
  state.exporting = true;
  renderOutput();
  try {
    const file = exportFile = await exportObsFile();
    $('exportRecovery').hidden = false;
    if (typeof window.showSaveFilePicker === 'function') {
      let writer;
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: file.filename,
          types: [{ description: 'Коллекция сцен OBS', accept: { 'application/json': ['.json'] } }]
        });
        writer = await handle.createWritable();
        await writer.write(file.text);
        await writer.close();
        toast('JSON сохранён. OBS → Коллекция сцен → Импорт.');
        return;
      } catch (error) {
        try { await writer?.abort(); } catch { /* release an unsuccessful file write */ }
        if (error.name === 'AbortError') return toast('Сохранение отменено. Можно повторить.');
        // Sandboxed and embedded browsers can expose the API but reject it.
      }
    }
    directDownload(file);
    toast('Сохранение JSON запрошено. Если файла нет — «Файл не появился?» под кнопкой.');
  } catch (error) { showError(error.message); }
  finally { state.exporting = false; renderOutput(); }
});
$('exportRecovery').addEventListener('click', async () => {
  try {
    // Rebuild for the currently selected match, not a previous export.
    exportFile = await exportObsFile();
    $('exportFilename').textContent = exportFile.filename;
    $('exportText').value = exportFile.text;
    if (!$('exportDialog').open) $('exportDialog').showModal();
  } catch (error) { showError(error.message); }
});
$('closeExport').addEventListener('click', () => $('exportDialog').close());
$('exportAgain').addEventListener('click', () => { if (exportFile) directDownload(exportFile); });
$('exportCopy').addEventListener('click', async () => {
  if (!exportFile) return;
  // Close before the manual-copy fallback opens its own modal dialog.
  $('exportDialog').close();
  await copy(exportFile.text);
});

function fillSource(source) {
  $('sourceUrl').value =
    `https://docs.google.com/spreadsheets/d/${source.id}/edit#gid=${source.gid}`;
  $('sourceGid').value = source.gid;
  $('scheduleUrl').value = source.scheduleGid ?
    `https://docs.google.com/spreadsheets/d/${source.scheduleId || source.id}/edit#gid=${source.scheduleGid}` : '';
  $('scheduleGid').value = source.scheduleGid || '';
}
function sheetLink(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Вставь ссылку на Google Sheets.'); }
  const match = url.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,100})(?:\/|$)/);
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' ||
      url.username || url.password || !match) {
    throw new Error('Вставь ссылку на Google Sheets.');
  }
  const gid = new URLSearchParams(url.hash.slice(1)).get('gid') || url.searchParams.get('gid') || '';
  return { id: match[1], gid: /^\d+$/.test(gid) ? gid : '' };
}
$('settingsBtn').addEventListener('click', () => {
  fillSource(state.source);
  $('copySeason3Entry').hidden = !validateSeason3VdoAccess(season3Access);
  $('sourceError').hidden = true;
  $('settingsDialog').showModal();
});
$('copySeason3Entry').addEventListener('click', () => {
  if (!validateSeason3VdoAccess(season3Access)) return;
  const bytes = new TextEncoder().encode(JSON.stringify(season3Access));
  const token = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const home = /^https?:$/.test(location.protocol) ? location.origin : 'https://oneshot-panel.pages.dev';
  const url = new URL('/', home);
  url.hash = SEASON3_ACCESS_HASH + token;
  $('settingsDialog').close();
  copy(url.href);
});
$('closeSettings').addEventListener('click', () => $('settingsDialog').close());
$('closeCopy').addEventListener('click', () => $('copyDialog').close());
$('resetSource').addEventListener('click', () => fillSource(DEFAULT_SOURCE));
for (const [urlField, gidField] of [['sourceUrl', 'sourceGid'], ['scheduleUrl', 'scheduleGid']]) {
  $(urlField).addEventListener('input', event => {
    try { $(gidField).value = sheetLink(event.currentTarget.value.trim()).gid; }
    catch { $(gidField).value = ''; }
  });
}
$('season3Source').addEventListener('click', () => {
  if (isSeason3() && state.source.scheduleId === SEASON3_SOURCE.scheduleId && state.source.scheduleGid === SEASON3_SOURCE.scheduleGid) {
    $('settingsDialog').close();
    return;
  }
  fillSource(SEASON3_SOURCE);
  $('settingsForm').requestSubmit();
});
$('season3Access').addEventListener('change', async event => {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  const errorBox = $('sourceError');
  try {
    const access = JSON.parse(await file.text());
    if (!validateSeason3VdoAccess(access)) throw new Error(`Проверь, что выбран JSON с ключами VDO ${WOMENS_CS2_NAME}.`);
    saveSeason3Access(access);
    if (isSeason3()) {
      $('settingsDialog').close();
      refresh();
    } else {
      fillSource(SEASON3_SOURCE);
      $('settingsForm').requestSubmit();
    }
  } catch (error) {
    errorBox.textContent = error instanceof SyntaxError ? 'Файл ключей должен быть в формате JSON.' : error.message;
    errorBox.hidden = false;
  } finally { input.value = ''; }
});
$('settingsForm').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const roster = sheetLink($('sourceUrl').value.trim());
    const gid = $('sourceGid').value.trim() || roster.gid;
    const scheduleUrl = $('scheduleUrl').value.trim();
    const schedule = scheduleUrl ? sheetLink(scheduleUrl) : null;
    const scheduleGid = $('scheduleGid').value.trim() || schedule?.gid;
    if (!/^\d+$/.test(gid) ||
        (scheduleUrl && !/^\d+$/.test(scheduleGid))) {
      throw new Error('Укажи числовой GID нужного листа.');
    }
    const source = {
      id: roster.id, gid, scheduleId: schedule?.id || null,
      scheduleGid: schedule ? scheduleGid : null
    };
    const sameSource = Object.keys(source).every(key => source[key] === state.source[key]);
    if (!sameSource) state.source = source;
    if (['1', '2', '3'].includes(seasonShortcut)) {
      const url = new URL(location.href);
      url.searchParams.delete('season');
      history.replaceState(history.state, '', url);
    }
    const stored = writeStorage('webcam-desk-source', { ...state.source, selected: true });
    if (sameSource) {
      $('settingsDialog').close();
      refresh();
      return;
    }
    state.streamIds = readStorage(streamStorageKey()) || {};
    state.teams = [];
    state.schedule = [];
    state.scheduleDay = '';
    renderScheduleDay();
    state.lastSync = null;
    state.a = '';
    state.b = '';
    state.keysA = [];
    state.keysB = [];
    state.matchKey = '';
    resetVeto();
    updateSourceLinks();
    $('settingsDialog').close();
    $('teamGrid').innerHTML =
      '<div class="empty-panel">Загружаем составы…</div>';
    renderOutput();
    renderVeto();
    refresh();
    if (!stored) {
      toast('Источник подключён. Браузер не разрешил сохранить настройки для следующего открытия.');
    }
  } catch (error) {
    $('sourceError').textContent = error.message;
    $('sourceError').hidden = false;
  }
});

function setupTournaments() {
  const picker = $('activeTournament'), form = $('tournamentForm'), dialog = $('tournamentDialog');
  const field = name => form.elements.namedItem(name);
  let events = [];
  if (customTournament && !cc3) saveTournament(customTournament);
  $('tournamentBar').hidden = false;
  $('editTournament').hidden = !customTournament || cc3;
  function renderPicker() {
    const currentId = state.lan.on ? reservesProfile ? pageEvent.slug : 'manual' : state.source.id;
    events = [...BUILTIN_TOURNAMENTS[game], ...savedTournaments(game)];
    if (!events.some(event => event.id === currentId)) events.push({ id: currentId, name: 'Текущая таблица' });
    picker.replaceChildren(...events.map(event => new Option(event.name, event.id)));
    picker.value = currentId;
    const recent = readStorage('oneshot-recent-tournaments') || {};
    recent[game] = currentId;
    writeStorage('oneshot-recent-tournaments',recent);
    for (const link of $('tournamentNav').querySelectorAll('[data-tournament-game]')) {
      const other = link.dataset.tournamentGame;
      const event = [...BUILTIN_TOURNAMENTS[other], ...savedTournaments(other)].find(row => row.id === recent[other]);
      if (event) link.href = tournamentUrl(other,event).href;
    }
  }
  document.addEventListener('oneshot:source',renderPicker);
  picker.addEventListener('change', () => {
    const selected = events.find(event => event.id === picker.value);
    if (selected) location.assign(tournamentUrl(game,selected));
  });
  function open(event) {
    form.reset();
    $('tournamentError').hidden = true;
    $('tournamentHeading').textContent = event ? 'Настроить турнир' : 'Новый турнир';
    field('layout').value = event ? (event.blocks ? 'blocks' : 'players') : (mlbbMode ? 'blocks' : 'players');
    if (event) {
      field('name').value = event.name;
      for (const [name, gid] of Object.entries({ roster:event.gid, schedule:event.scheduleGid, playoffs:event.playoffsGid, assets:event.assetsGid })) {
        field(name).value = gid ? `https://docs.google.com/spreadsheets/d/${event.id}/edit#gid=${gid}` : '';
      }
      if (event.drive) field('drive').value = `https://drive.google.com/drive/folders/${event.drive}`;
    }
    dialog.showModal();
  }
  $('newTournament').addEventListener('click', () => open(null));
  $('editTournament').addEventListener('click', () => open(customTournament));
  $('closeTournament').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    const errorBox = $('tournamentError');
    const value = name => field(name).value.trim();
    submit.disabled = true;
    errorBox.hidden = true;
    try {
      const roster = sheetTab(value('roster'));
      if (!roster || !value('name')) throw Error('Укажи название и ссылку на вкладку составов с GID.');
      if (BUILTIN_TOURNAMENTS[game].some(event => event.id === roster.id)) throw Error('Эта таблица уже подключена. Для нового турнира создай её копию.');
      const profile = { ...roster, game, name: value('name'), blocks: value('layout') === 'blocks' };
      for (const name of ['schedule','playoffs','assets']) {
        if (!value(name)) continue;
        const tab = sheetTab(value(name));
        if (!tab || tab.id !== roster.id) throw Error('Все вкладки турнира должны быть в той же таблице, что и составы.');
        profile[name + 'Gid'] = tab.gid;
      }
      if (value('drive')) {
        profile.drive = driveFolderId(value('drive'));
        if (!profile.drive) throw Error('Вставь ссылку на папку Google Drive.');
      }
      const rows = await sheetRows(profile,profile.gid,'A1:Z2000',AbortSignal.timeout(12000));
      if (profile.blocks) parseSeason3Roster(rows,{mlbb:true});
      else parseTeams(rows,{requireRoom:false});
      const accessKey = `oneshot-mlbb-access-v1-${game}-${profile.id}`;
      const url = tournamentUrl(game,profile);
      if (!validMlbbSeed(readStorage(accessKey))) {
        const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2,'0')).join('');
        url.hash = MLBB_ACCESS_HASH + seed;
      }
      saveTournament(profile);
      location.assign(url);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally { submit.disabled = false; }
  });
}

document.querySelectorAll('.brand img').forEach(dropBrokenImage);
if (game) setupTournaments();
updateSourceLinks();
renderOutput();
renderVeto();
loadTemplate();
if (!dotaMode && (!customTournament || cc3)) loadLogos();
refresh();
