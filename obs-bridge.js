import { ObsClient, OBS_DEFAULT_URL, applyMatch, emitVeto, loopbackObsUrl } from './obs.js';
import { VdoLink, bridgeSecrets, normalizeCode, newBridgeCode } from './vdo.js';
import { mountQrReader, parseObsQr, localObsUrl, pairingUrl, drawQr } from './assets/obs-qr.js';
import { ChunkAssembler } from './lan-event.js';

// The OBS dock: receives sealed commands from the panel over VDO.Ninja and
// runs them against this computer's obs-websocket.
const $ = id => document.getElementById(id);
const STORE = 'oneshot-obs-bridge';
let link = null, obs = null, panelSeen = 0, presence;

function read() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
function save(value) {
  try { localStorage.setItem(STORE, JSON.stringify(value)); } catch { /* not kept */ }
}
function status(id, text, kind) {
  $(id).textContent = text;
  $(id + 'Dot').className = kind || '';
}
function log(text, kind = '') {
  const item = document.createElement('li');
  item.className = kind;
  item.textContent = `${new Date().toLocaleTimeString('ru-RU')} · ${text}`;
  $('dockLog').prepend(item);
  while ($('dockLog').children.length > 20) $('dockLog').lastChild.remove();
}

// One connection, shared by commands that arrive while it is still opening.
let connecting = null;
function connectObs() {
  if (obs?.socket && connecting) return connecting;
  const { url, password } = read();
  obs = new ObsClient(url || OBS_DEFAULT_URL, password || '');
  const client = obs;
  connecting = client.connect().then(() => {
    if (obs !== client) return client; // replaced meanwhile: its status is not ours to show
    status('dockObs', `OBS: подключён${client.version ? ` · WebSocket ${client.version}` : ''}`, 'good');
    announce();
    return client;
  }, error => {
    if (obs === client) { obs = null; connecting = null; }
    status('dockObs', error.message, 'bad');
    announce();
    throw error;
  });
  return connecting;
}

// The panel (often a phone) may send this dock's OBS port and password.
// They are kept only once OBS accepts them; until then the old ones stay.
async function adoptObs({ url, password }) {
  const target = loopbackObsUrl(url);
  const secret = typeof password === 'string' ? password : '';
  const client = await new ObsClient(target, secret).connect();
  obs?.close();
  obs = client;
  connecting = Promise.resolve(client);
  save({ ...read(), url: target, password: secret });
  $('dockUrl').value = target;
  $('dockPassword').value = secret;
  status('dockObs', `OBS: подключён${client.version ? ` · WebSocket ${client.version}` : ''}`, 'good');
  log('Подключение к OBS настроено из панели', 'good');
  announce();
  return { ok: true, obs: $('dockObs').textContent };
}

// LAN cards (a page with the photo inside) arrive in parts and wait here,
// named by their content; a match then only refers to them.
const cards = new ChunkAssembler();
function matchWithCards(match) {
  if (!match || typeof match !== 'object') return match;
  // Cards come only from parts the dock put together itself, never ready-made in the command.
  const { cardRefs, cardDocs: _sent, ...rest } = match, cardDocs = {};
  if (!cardRefs) return rest;
  if (typeof cardRefs !== 'object') throw Object.assign(new Error('Неверные карточки.'), { cards: 'missing' });
  for (const [key, named] of Object.entries(cardRefs)) {
    const url = typeof named === 'string' ? cards.get(named) : null;
    if (!url) throw Object.assign(new Error('Карточки не дошли до окна Oneshot: отправляю их ещё раз.'), { cards: 'missing' });
    cardDocs[key] = url;
  }
  return { ...rest, cardDocs };
}

// Commands run one at a time (two admins, or a retry, must not interleave
// renames in OBS), and a repeated id gets the same result without running
// again: the panel resends until it hears back.
let queue = Promise.resolve();
const results = new Map();
function handle(message) {
  panelSeen = Date.now();
  status('dockPanel', 'Панель: на связи', 'good');
  if (!message || typeof message !== 'object' || typeof message.id !== 'string') return;
  if (results.has(message.id)) {
    const done = results.get(message.id);
    if (done) link?.send(done);
    return;
  }
  results.set(message.id, null);
  if (results.size > 100) results.delete(results.keys().next().value);
  queue = queue.then(() => run(message)).catch(() => {});
}
async function run(message) {
  const reply = extra => {
    const result = { type: 'result', id: message.id, ...extra };
    results.set(message.id, result);
    return link?.send(result);
  };
  try {
    if (message.type === 'hello') {
      await connectObs().catch(() => {});
      return reply({ ok: !!obs, obs: $('dockObs').textContent });
    }
    if (message.type === 'obs-config') return reply(await adoptObs(message));
    if (message.type === 'cards-have') {
      const keys = Array.isArray(message.keys) ? message.keys.slice(0, 40) : [];
      return reply({ ok: true, have: keys.filter(key => typeof key === 'string' && cards.has(key)) });
    }
    if (message.type === 'blob') {
      cards.add(message.key, message.index, message.count, message.data);
      return reply({ ok: true });
    }
    const client = await connectObs();
    if (['apply', 'apply-camera', 'apply-camera-zoom', 'apply-camera-layout', 'apply-camera-orientation', 'apply-camera-mlbb'].includes(message.type)) {
      const match = matchWithCards(message.match);
      const summary = await applyMatch(client, message.type==='apply' ? {...match,legacyCamera:true} : match);
      log(`Матч отправлен: ${message.title || 'без названия'}`, 'good');
      return reply({ ok: true, summary });
    }
    if (message.type === 'veto') {
      await emitVeto(client, message.state);
      return reply({ ok: true });
    }
    reply({ ok: false, error: 'Неизвестная команда.' });
  } catch (error) {
    log(error.message, 'bad');
    reply({ ok: false, error: error.message, ...(error.cards ? { cards: error.cards } : {}) });
  }
}

// Lets the panel show whether this OBS is reachable without sending a match.
function announce() {
  link?.send({ type: 'presence', obs: $('dockObs').textContent, ok: !!obs?.socket });
}

// OBS restarted or its WebSocket server was switched off: say so and retry.
function watchObs() {
  if (obs && !obs.socket && !connecting) obs = null;
  if (obs && obs.socket === null) {
    obs = null;
    connecting = null;
    status('dockObs', 'OBS: связь потеряна, подключаемся снова…', 'bad');
    log('Связь с OBS потеряна', 'bad');
  }
  if (!obs) connectObs().catch(() => {});
}
let startRevision = 0;
async function start() {
  const revision = ++startRevision;
  const settings = read();
  link?.close();
  link = null;
  clearInterval(presence);
  if (!normalizeCode(settings.code)) {
    status('dockPanel', 'Панель: вставь код связи', '');
    return;
  }
  const secrets = await bridgeSecrets(settings.code);
  // A second «Подключить» while the key was derived: only the newest starts.
  if (revision !== startRevision) return;
  link = new VdoLink(secrets, 'dock', handle, peers => {
    if (!peers && Date.now() - panelSeen > 30000) status('dockPanel', 'Панель: ждём', '');
  });
  status('dockPanel', 'Панель: ждём', '');
  connectObs().catch(() => {});
  presence = setInterval(() => { watchObs(); announce(); }, 10000);
}

const fromHash = normalizeCode(new URLSearchParams(location.hash.slice(1)).get('k'));
const initial = read();
if (fromHash && fromHash !== initial.code) save({ ...initial, code: fromHash });
else if (!normalizeCode(initial.code)) save({ ...initial, code: newBridgeCode() });
const current = read();
$('dockCode').value = current.code || '';
$('dockUrl').value = current.url || OBS_DEFAULT_URL;
$('dockPassword').value = current.password || '';
$('dockForm').addEventListener('submit', event => {
  event.preventDefault();
  const code = normalizeCode($('dockCode').value);
  if (!code) return log('Код связи: 16 букв и цифр из панели.', 'bad');
  save({ code, url: $('dockUrl').value.trim() || OBS_DEFAULT_URL, password: $('dockPassword').value });
  obs?.close();
  obs = null;
  connecting = null;
  log('Настройки сохранены');
  start();
  refreshPairing();
});
let pairRevision = 0;
function refreshPairing() {
  const url = pairingUrl(location.origin, read().code);
  $('dockPairUrl').value = url;
  if (!$('dockPair').open) return;
  const revision = ++pairRevision;
  // Render away from the visible canvas so a changed code cannot leave a stale QR.
  const canvas = document.createElement('canvas');
  $('dockPairCanvas').hidden = true;
  drawQr(canvas, url).then(() => {
    if (revision !== pairRevision) return;
    const target = $('dockPairCanvas');
    target.width = canvas.width; target.height = canvas.height;
    target.getContext('2d').drawImage(canvas, 0, 0);
    target.hidden = false;
  }).catch(() => { $('dockPairHint').textContent = 'QR не удалось показать. Скопируй ссылку для телефона выше.'; });
}
$('dockPair').addEventListener('toggle', () => { if ($('dockPair').open) refreshPairing(); });
mountQrReader($('dockQr'), {
  hint: 'Загрузи скриншот QR из OBS → Сервис → Настройки сервера WebSocket → Показать сведения о подключении. Все поля можно заполнять и менять вручную.',
  onRead(text) {
    const settings = parseObsQr(text);
    $('dockUrl').value = localObsUrl(settings.url);
    $('dockPassword').value = settings.password;
    return 'Адрес, порт и пароль заполнены. 127.0.0.1 — этот компьютер. Проверь поля и нажми «Подключить».';
  }
});
refreshPairing();
start();
