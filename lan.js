// The event panel (site only): an address whose event has no sheets
// (events/<slug>/event.json, kind manual — a LAN) gets the tabs «Команды»,
// «Матчи», «Компы» and «Событие». app.js keeps the data (window.oneshotPanel
// .lan / setLan); here it is edited right where it is shown. Names and nicks
// from people go into the page as text only.
import { lanId, newLanPrefix, personKey, cardKey, mergeLanSchedule, lanPlayerSlot, lanStageBroadcast, venuePcNumber, LAN_LIMITS, LAN_SEATS, MATCH_FORMATS } from './core.js';
import { showView } from './live.js';
import { DEFAULT_TOURNAMENT } from './assets/veto-short-links.js';
import {
  readZip, collectTeams, AssetStore, indexedAssets, normalizeAssets, cardDocs, paletteFrom, DEFAULT_COLORS, ASSETS_STORE
} from './lan-event.js';
import { processImage, drawCardPreview, drawThumb } from './lan-images.js';

const $ = id => document.getElementById(id);
const panel = () => window.oneshotPanel;
const EVENT = globalThis.oneshotEvent || null;
const random = n => crypto.getRandomValues(new Uint8Array(n));
// A small DOM builder: text is always text.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key.startsWith('data-') || key.startsWith('aria-') || key === 'role') node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

// ---------- the event's data ----------
// draft: what is being edited (the inputs hold on to its objects); every
// change goes to app.js, which keeps a cleaned copy (debounced while typing).
let draft = structuredClone(panel().lan());
let commitTimer = 0;
function commit(now = false) {
  clearTimeout(commitTimer);
  const run = () => {
    const stored = panel().setLan(draft);
    if (!stored) panel().toast('Браузер не дал сохранить: изменения продержатся до перезагрузки.');
    applyEvent();
    renderSeats();
  };
  if (now) run(); else commitTimer = setTimeout(run, 350);
}
const allIds = () => [...draft.teams.flatMap(t => [t.id, ...t.players.map(p => p.id)]), ...draft.matches.map(m => m.id)];
const newId = () => lanId(random(6), allIds());
const teamOf = id => draft.teams.find(t => t.id === id);
const eventName = () => draft.event.name || EVENT?.name || 'ЛАН';

// Photos and logos: IndexedDB (lan-event.js AssetStore), by team and player id.
const assetKey = document.documentElement.dataset.game && /^trudovye-rezervy-(?:dota2|cs2)$/.test(EVENT?.slug || '') ?
  `${ASSETS_STORE}-${EVENT.slug}` : EVENT?.slug === 'dota2' ? `${ASSETS_STORE}-dota2` : ASSETS_STORE;
const store = new AssetStore({ key: assetKey, db: globalThis.indexedDB ? indexedAssets(globalThis.indexedDB, assetKey) : null });
const loaded = store.load().then(migrateAssets).then(() => { renderTeams(); paintLogos(); paintPreview(); });
// Photos imported before ids existed were kept by team name and nick.
async function migrateAssets() {
  const assets = structuredClone(store.assets);
  let moved = false;
  for (const team of draft.teams) {
    const logo = assets.logos[personKey(team.name)];
    if (logo && !assets.logos[team.id]) { assets.logos[team.id] = logo; moved = true; }
    for (const p of team.players) {
      const photo = assets.photos[cardKey(team.name, p.nick)];
      if (photo && !assets.photos[p.id]) { assets.photos[p.id] = photo; moved = true; }
    }
  }
  if (moved) await store.save(assets);
}
const palette = () => paletteFrom({
  accent: draft.event.accent || EVENT?.colors?.accent, deep: draft.event.deep || EVENT?.colors?.deep, black: draft.event.black || EVENT?.colors?.black
});
// OBS gets every card as one page with its photo inside.
panel().setCardDocs(players => cardDocs(players, store.assets, palette()));

// ---------- the event's look on the panel ----------
let appliedName = '';
function applyEvent() {
  const name = eventName();
  $('eventTitle').textContent = name;
  $('eventTitle').hidden = EVENT?.slug === 'dota2' && !draft.event.name;
  document.title = `${name} · Oneshot`;
  $('footerNote').textContent = `Веб-панель · ${name} · ЛАН`;
  if (!EVENT?.modules?.veto) return;
  // Only a name that came from here (or the default) is replaced: one typed by
  // hand in the captains' block survives reloads.
  const tournament = $('cvTournament');
  const auto = ['', DEFAULT_TOURNAMENT, name, appliedName, EVENT?.name].includes(tournament.value);
  if (auto && tournament.value !== name) {
    tournament.value = name;
    tournament.dispatchEvent(new Event('change'));
  }
  appliedName = name;
}
function setStatus(id, text, bad = false) {
  $(id).textContent = text;
  $(id).classList.toggle('bad', bad);
}

// ---------- «Команды» ----------
let pickTarget = null;
const imageFile = file => file && (/^image\/(png|jpe?g|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || ''));
async function setImage(target, file) {
  if (!imageFile(file)) {
    setStatus('ltStatus', /heic|heif/i.test(`${file?.type} ${file?.name}`) ?
      'HEIC браузер не открывает: на iPhone «Скопировать объект» и вставь в «Файлы» — получится PNG.' : 'Нужна картинка PNG, JPG или WEBP.', true);
    return;
  }
  setStatus('ltStatus', 'Обрабатываем картинку…');
  try {
    const { url, warning } = await processImage(file, target.kind);
    await loaded;
    const assets = structuredClone(store.assets);
    if (target.kind === 'logo') assets.logos[target.id] = url; else assets.photos[target.id] = url;
    if (!await store.save(assets)) throw new Error('браузеру не хватило места');
    setStatus('ltStatus', warning ? `Готово, но картинка ${warning}: фон останется на карточке.` : 'Готово.', Boolean(warning));
    paintSlots();
    paintLogos();
    paintPreview();
  } catch (error) { setStatus('ltStatus', `Не получилось: ${error.message}.`, true); }
}
async function clearImage(target) {
  const assets = structuredClone(store.assets);
  delete (target.kind === 'logo' ? assets.logos : assets.photos)[target.id];
  await store.save(assets);
  paintSlots();
  paintLogos();
}
// A logo or photo square: click to choose, drop a file on it, or paste.
function slot(kind, id, label, nick = '') {
  const fallback = kind === 'logo' ? 'Лого' : EVENT?.portraitCatalog && nick ? [...nick].slice(0, 2).join('').toUpperCase() : '+ фото';
  const button = el('button', {
    type: 'button', class: `lt-slot lt-${kind}`, 'data-slot-kind': kind, 'data-slot-id': id, 'aria-label': label,
    title: `${label}: нажми, перетащи картинку или вставь (Ctrl+V)`,
    onclick: () => { pickTarget = { kind, id }; $('ltImage').click(); },
    ondragover: event => { event.preventDefault(); button.classList.add('drop'); },
    ondragleave: () => button.classList.remove('drop'),
    ondrop: event => { event.preventDefault(); button.classList.remove('drop'); setImage({ kind, id }, event.dataTransfer.files[0]); }
  }, el('canvas', { width: kind === 'logo' ? 176 : 112, height: kind === 'logo' ? 176 : 112 }), el('span', { class: 'lt-slot-empty', text: fallback }));
  return el('span', { class: 'lt-slot-wrap' }, button,
    el('button', { type: 'button', class: 'lt-clear', 'aria-label': `Убрать: ${label}`, title: 'Убрать картинку', text: '×', onclick: () => clearImage({ kind, id }) }));
}
async function paintSlots() {
  await loaded;
  for (const button of $('ltGrid').querySelectorAll('[data-slot-kind]')) {
    const { slotKind: kind, slotId: id } = button.dataset;
    const image = (kind === 'logo' ? store.assets.logos : store.assets.photos)[id] || '';
    const shown = image ? await drawThumb(button.querySelector('canvas'), image, kind === 'photo' ? 'head' : 'contain') : false;
    if (!image) button.querySelector('canvas').getContext('2d').clearRect(0, 0, 999, 999);
    button.classList.toggle('filled', shown);
    button.parentElement.classList.toggle('filled', shown);
  }
}
function playerRow(team, player, index) {
  const explicit = team.players.some(p => Object.hasOwn(p, 'slot'));
  const nick = el('input', {
    class: 'lt-nick', value: player.nick, maxLength: 40, placeholder: explicit ? 'Ник не указан' : index < LAN_SEATS ? `Игрок ${index + 1}` : 'Запасной',
    spellcheck: false, autocomplete: 'off', 'aria-label': `Ник игрока ${index + 1} в ${team.name || 'команде'}`,
    oninput: () => { player.nick = nick.value; commit(); countPlayers(team.id); },
    onchange: () => commit(true),
    onkeydown: event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const next = nick.closest('li').nextElementSibling?.querySelector('.lt-nick') ||
        nick.closest('li').nextElementSibling?.nextElementSibling?.querySelector('.lt-nick');
      if (next) next.focus(); else addPlayer(team.id);
    }
  });
  const slotSelect = explicit ? el('select', {
    class: 'lt-player-slot', 'aria-label': `Место игрока ${player.nick || index + 1}`,
    onchange: () => {
      player.slot = lanPlayerSlot(Number(slotSelect.value));
      for (const other of team.players) if (other !== player && player.slot && other.slot === player.slot) other.slot = 0;
      commit(true);
      renderTeams();
      $('ltGrid').querySelector(`[data-player-id="${player.id}"] .lt-player-slot`)?.focus();
    }
  }, ...Array.from({ length: LAN_SEATS + 1 }, (_, slot) => el('option', {
    value: String(slot), text: slot ? String(slot) : '—', selected: slot === lanPlayerSlot(player.slot)
  }))) : null;
  return el('li', { class: `lt-player${explicit ? ' has-place' : ''}`, 'data-player-id': player.id },
    slot('photo', player.id, `Фото ${player.nick || `игрока ${index + 1}`}`, player.nick), nick,
    slotSelect,
    el('button', { type: 'button', class: 'text-button lt-card-btn', text: 'Карточка', title: 'Как игрок выглядит на карточке в OBS',
      onclick: () => openCard(team.id, player.id) }),
    el('button', { type: 'button', class: 'icon-button lt-remove', text: '×', 'aria-label': `Убрать игрока ${player.nick || index + 1}`,
      onclick: () => removePlayer(team.id, player.id) }));
}
function teamCard(team, duplicate) {
  const name = el('input', {
    class: 'lt-name', value: team.name, maxLength: 60, placeholder: 'Название команды', spellcheck: false, autocomplete: 'off',
    'aria-label': 'Название команды',
    oninput: () => { team.name = name.value; commit(); markDuplicates(); },
    onchange: () => commit(true),
    onkeydown: event => { if (event.key === 'Enter') { event.preventDefault(); name.closest('.lt-card').querySelector('.lt-nick')?.focus(); } }
  });
  const rows = [];
  const explicit = team.players.some(p => Object.hasOwn(p, 'slot'));
  team.players.forEach((player, index) => {
    if (!explicit && index === LAN_SEATS) rows.push(el('li', { class: 'lt-subs', text: 'Запасные' }));
    rows.push(playerRow(team, player, index));
  });

  return el('article', { class: `lt-card${duplicate ? ' dup' : ''}`, 'data-team-id': team.id },
    el('header', { class: 'lt-head' }, slot('logo', team.id, `Логотип ${team.name || 'команды'}`), name,
      el('button', { type: 'button', class: 'icon-button lt-remove', text: '×', 'aria-label': `Удалить команду ${team.name}`,
        title: 'Удалить команду', onclick: () => removeTeam(team.id) })),
    el('p', { class: 'lt-warn', hidden: !duplicate, text: 'Такое название уже есть — эта команда не попадёт в эфир, пока не переименуешь.' }),
    el('ol', { class: 'lt-players' }, ...rows),
    el('footer', { class: 'lt-foot' },
      el('button', { type: 'button', class: 'text-button', text: '+ Игрок', disabled: team.players.length >= LAN_LIMITS.players,
        onclick: () => addPlayer(team.id) }),
      el('span', { class: 'muted lt-count', text: playersText(team) })));
}
function playersText(team) {
  const named = team.players.filter(p => p.nick.trim()).length;
  if (team.players.some(p => Object.hasOwn(p, 'slot'))) {
    const slots = team.players.filter(p => p.nick.trim() && lanPlayerSlot(p.slot)).map(p => p.slot);
    const assigned = slots.filter((slot, index) => slots.indexOf(slot) === index && slots.lastIndexOf(slot) === index).length;
    return `${assigned} с местом · ${named - assigned} без места`;
  }
  return `${Math.min(named, LAN_SEATS)} в основе${named > LAN_SEATS ? ` · ${named - LAN_SEATS} запасн.` : ''}`;
}
function countPlayers(teamId) {
  const team = teamOf(teamId), count = $('ltGrid').querySelector(`[data-team-id="${teamId}"] .lt-count`);
  if (team && count) count.textContent = playersText(team);
}
// A name met earlier in the list (app.js skips the later team).
function duplicates() {
  const seen = new Set(), repeated = new Set();
  for (const team of draft.teams) {
    const key = team.name.trim().toLowerCase();
    if (key && seen.has(key)) repeated.add(team.id);
    seen.add(key);
  }
  return repeated;
}
// While a name is typed the cards stay as they are (a redraw would take the focus away).
function markDuplicates() {
  const repeated = duplicates();
  for (const card of $('ltGrid').querySelectorAll('.lt-card')) {
    card.classList.toggle('dup', repeated.has(card.dataset.teamId));
    card.querySelector('.lt-warn').hidden = !repeated.has(card.dataset.teamId);
  }
}
function renderTeams() {
  const repeated = duplicates();
  const cards = draft.teams.map(team => teamCard(team, repeated.has(team.id)));
  $('ltGrid').replaceChildren(...(cards.length ? cards : [el('div', { class: 'lt-empty' },
    el('p', { text: 'Пока нет ни одной команды.' }),
    el('p', { class: 'muted', text: 'Нажми «+ Команда» и впиши название и ники — или загрузи папку с Drive, и всё заполнится само.' }))]));
  $('ltAddTeam').disabled = draft.teams.length >= LAN_LIMITS.teams;
  paintSlots();
}

function setupPortraitCatalog() {
  const asset = EVENT?.portraitCatalog ||
    (/^trudovye-rezervy-(?:dota2|cs2)$/.test(EVENT?.slug || '') ? 'assets/events/trudovye-rezervy/trurez-portraits.json' : '');
  if (!asset) return;
  const catalog = $('portraitCatalog');
  const search = $('portraitSearch');
  const base = '/' + asset.slice(0, asset.lastIndexOf('/') + 1) + 'portraits/';
  let players = [], loading = false;
  const renderCatalog = () => {
    const query = personKey(search.value);
    const matches = players.filter(player => personKey(player.nick).includes(query) || personKey(player.team).includes(query));
    $('portraitStatus').textContent = matches.length ? `Найдено: ${matches.length}` : 'Игроки не найдены';
    $('portraitList').replaceChildren(...matches.map(player => el('li', {},
      el('img', { src: base + player.file, alt: '', loading: 'lazy', decoding: 'async' }),
      el('span', {}, el('strong', { text: player.nick }), el('small', { text: player.team })))));
  };
  catalog.addEventListener('toggle', async () => {
    if (!catalog.open || players.length || loading) return;
    loading = true;
    $('portraitStatus').textContent = 'Загружаем игроков…';
    try {
      const response = await fetch('/' + asset, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Каталог недоступен');
      players = (await response.json()).filter(player =>
        typeof player?.nick === 'string' && typeof player.team === 'string' && /^lan-[a-z0-9-]+\.webp$/.test(player.file));
      renderCatalog();
    } catch { $('portraitStatus').textContent = 'Каталог не загрузился. Сверни и открой его ещё раз.'; }
    finally { loading = false; }
  });
  search.addEventListener('input', () => { if (players.length) renderCatalog(); });
  catalog.hidden = false;
}
function addTeam() {
  if (draft.teams.length >= LAN_LIMITS.teams) return;
  const team = { id: newId(), name: '', players: [] };
  draft.teams.push(team);
  for (let i = 0; i < LAN_SEATS; i++) team.players.push({ id: newId(), nick: '' });
  commit(true);
  renderTeams();
  $('ltGrid').querySelector(`[data-team-id="${team.id}"] .lt-name`)?.focus();
}
function addPlayer(teamId) {
  const team = teamOf(teamId);
  if (!team || team.players.length >= LAN_LIMITS.players) return;
  const player = { id: newId(), nick: '' };
  team.players.push(player);
  commit(true);
  renderTeams();
  $('ltGrid').querySelector(`[data-player-id="${player.id}"] .lt-nick`)?.focus();
}
async function removePlayer(teamId, playerId) {
  const team = teamOf(teamId), player = team?.players.find(p => p.id === playerId);
  if (!player) return;
  if ((player.nick || store.assets.photos[playerId]) && !window.confirm(`Убрать игрока ${player.nick || ''} вместе с фото?`)) return;
  team.players = team.players.filter(p => p.id !== playerId);
  commit(true);
  renderTeams();
  if (store.assets.photos[playerId]) await clearImage({ kind: 'photo', id: playerId });
}
async function removeTeam(teamId) {
  const team = teamOf(teamId);
  if (!team) return;
  if ((team.name || team.players.some(p => p.nick)) && !window.confirm(`Удалить команду ${team.name || ''} вместе с игроками, фото и лого?`)) return;
  draft.teams = draft.teams.filter(t => t.id !== teamId);
  for (const m of draft.matches) { if (m.a === teamId) m.a = ''; if (m.b === teamId) m.b = ''; }
  commit(true);
  renderTeams();
  renderMatches();
  const assets = structuredClone(store.assets);
  delete assets.logos[teamId];
  for (const p of team.players) delete assets.photos[p.id];
  await store.save(assets);
}

// A Drive folder: a folder per team, «nick.png» per player and logo.png.
const logLine = (text, bad) => $('ltLog').append(el('li', { class: bad ? 'bad' : '', text }));
let importing = false;
async function importFiles(files) {
  if (importing) return;
  importing = true;
  $('ltLog').replaceChildren();
  for (const id of ['ltPickZip', 'ltPickFolder']) $(id).disabled = true;
  try {
    await loaded;
    const { teams, problems } = collectTeams(files);
    if (!teams.length) throw new Error('В выбранном нет папок команд с картинками (PNG, JPG, WEBP).');
    const assets = structuredClone(store.assets), jobs = [], failed = [], warned = [];
    for (const found of teams) {
      let team = draft.teams.find(t => personKey(t.name) === personKey(found.name));
      if (!team) {
        if (draft.teams.length >= LAN_LIMITS.teams) { failed.push(`${found.name}: больше ${LAN_LIMITS.teams} команд не помещается`); continue; }
        team = { id: newId(), name: found.name, players: [] };
        draft.teams.push(team);
      }
      if (found.logo) jobs.push({ label: `${team.name} / лого`, kind: 'logo', id: team.id, file: found.logo });
      else warned.push(`${team.name}: нет logo.png — вместо лого будет только название`);
      for (const [nick, file] of found.players) {
        let player = team.players.find(p => personKey(p.nick) === personKey(nick)) || team.players.find(p => !p.nick);
        if (!player) {
          if (team.players.length >= LAN_LIMITS.players) { failed.push(`${team.name} / ${nick}: в команде уже ${LAN_LIMITS.players} игроков`); continue; }
          player = { id: newId(), nick };
          team.players.push(player);
        }
        player.nick = nick;
        jobs.push({ label: `${team.name} / ${nick}`, kind: 'photo', id: player.id, file });
      }
    }
    let done = 0;
    const queue = [...jobs];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const { url, warning } = await processImage(await job.file.blob(), job.kind);
          (job.kind === 'logo' ? assets.logos : assets.photos)[job.id] = url;
          if (warning) warned.push(`${job.label}: ${warning}`);
        } catch (error) { failed.push(`${job.label}: ${error.message} — карточка будет без картинки`); }
        setStatus('ltStatus', `Обрабатываем ${++done} из ${jobs.length}…`);
      }
    };
    await Promise.all([worker(), worker()]);
    if (!await store.save(assets)) throw new Error('Браузеру не хватило места для фото.');
    commit(true);
    renderTeams();
    for (const text of [...problems, ...failed, ...warned]) logLine(text, true);
    for (const found of teams) logLine(`${found.name}: ${found.players.size} фото${found.logo ? ', лого ✓' : ''}`);
    setStatus('ltStatus', `Загружено: ${teams.length} ${teams.length === 1 ? 'команда' : 'команд(ы)'}, ${jobs.length} картинок.`);
    paintLogos();
  } catch (error) {
    setStatus('ltStatus', error.message, true);
  } finally {
    importing = false;
    for (const id of ['ltPickZip', 'ltPickFolder']) $(id).disabled = false;
  }
}

// The card of a player as OBS will show it.
function cardDialog() {
  let dialog = $('ltCardDialog');
  if (dialog) return dialog;
  dialog = el('dialog', { id: 'ltCardDialog', class: 'lt-card-dialog', 'aria-labelledby': 'ltCardHeading' },
    el('div', { class: 'dialog-head' }, el('h2', { id: 'ltCardHeading', text: 'Карточка в OBS' }),
      el('button', { type: 'button', class: 'icon-button', text: '×', 'aria-label': 'Закрыть', onclick: () => dialog.close() })),
    el('canvas', { id: 'ltCardCanvas', class: 'lan-preview', width: 960, height: 540, role: 'img', 'aria-label': 'Карточка игрока' }),
    el('p', { id: 'ltCardCaption', class: 'muted' }),
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', class: 'button', text: '← Предыдущий', onclick: () => stepCard(-1) }),
      el('button', { type: 'button', class: 'button', text: 'Следующий →', onclick: () => stepCard(1) })));
  document.body.append(dialog);
  return dialog;
}
let cardAt = null;
const everyone = () => draft.teams.flatMap(t => t.players.filter(p => p.nick).map(p => ({ team: t, player: p })));
async function showCard() {
  const list = everyone();
  const at = list.findIndex(x => x.player.id === cardAt);
  const { team, player } = list[Math.max(0, at)] || {};
  if (!player) return;
  cardAt = player.id;
  const photo = store.assets.photos[player.id] || '', logo = store.assets.logos[team.id] || '';
  await drawCardPreview($('ltCardCanvas'), { team: team.name, nick: player.nick, photo, logo, colors: palette() });
  $('ltCardCaption').textContent = `${player.nick} (${team.name || 'без названия'}) — ${photo ? 'фото есть' : 'фото нет'}, ${logo ? 'лого есть' : 'лого нет'}.`;
}
function openCard(teamId, playerId) {
  const player = teamOf(teamId)?.players.find(p => p.id === playerId);
  if (!player?.nick) return setStatus('ltStatus', 'Сначала впиши ник — карточка показывает его.', true);
  cardAt = playerId;
  cardDialog().showModal();
  showCard();
}
function stepCard(step) {
  const list = everyone();
  const at = list.findIndex(x => x.player.id === cardAt);
  cardAt = list[(at + step + list.length) % list.length]?.player.id ?? null;
  showCard();
}

// Logos of the teams in «Эфир» (app.js leaves a place for them).
async function paintLogos() {
  await loaded;
  for (const box of document.querySelectorAll('#teamGrid [data-lan-logo]')) {
    const logo = store.assets.logos[box.dataset.lanLogo];
    if (!logo) continue;
    let canvas = box.querySelector('canvas');
    if (!canvas) { canvas = el('canvas', { width: 68, height: 68 }); box.replaceChildren(canvas); box.classList.add('has-logo'); }
    drawThumb(canvas, logo);
  }
  for (const canvas of document.querySelectorAll('#teamGrid [data-lan-player-photo]')) {
    const photo = store.assets.photos[canvas.dataset.lanPlayerPhoto];
    if (photo && await drawThumb(canvas, photo, 'head')) { canvas.hidden = false; continue; }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#283b4b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 25px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText([...canvas.dataset.lanPlayerNick].slice(0, 2).join('').toUpperCase(), 32, 33);
    canvas.hidden = false;
  }
}

// ---------- «Матчи» ----------
const TEMPLATE = ['Полуфинал 1', 'Полуфинал 2', 'Финал'];
const expandedMatches = new Set();
let initialRosterShown = false;
function teamSelect(match, side) {
  const select = el('select', { class: 'em-team', 'aria-label': side === 'a' ? 'Первая команда' : 'Вторая команда',
    onchange: () => { match[side] = select.value; commit(true); renderMatches(); } },
  el('option', { value: '', text: 'команда' }),
  ...draft.teams.filter(t => t.name).map(t => el('option', { value: t.id, text: t.name, selected: match[side] === t.id, disabled: match[side === 'a' ? 'b' : 'a'] === t.id })));
  return select;
}

function matchRoster(team, side, lineup) {
  const players = team?.players.filter(player => player.nick) || [];
  const explicit = team?.players.some(player => Object.hasOwn(player, 'slot'));
  const assigned = new Map((lineup || []).map((player, index) => [player?.playerId, index + 1]));
  const seats = new Map(players.map((player, index) => {
    const planned = lanPlayerSlot(explicit ? player.slot : index + 1);
    const duplicate = explicit && players.some(other => other !== player && other.slot === planned);
    return [player.id, lineup ? assigned.get(player.id) : duplicate ? 0 : planned];
  }));
  const order = player => seats.get(player.id) || LAN_SEATS + 1;
  return el('section', { class: 'em-roster' },
    el('h4', { text: team?.name || 'Команда уточняется' }),
    players.length ? el('ul', { class: 'em-roster-players' },
      ...[...players].sort((a, b) => order(a) - order(b)).map(player => {
        const seat = seats.get(player.id);
        const initials = [...player.nick].slice(0, 2).join('').toUpperCase();
        return el('li', { class: 'em-roster-player' },
          el('span', { class: 'em-avatar', 'aria-hidden': 'true' },
            el('span', { text: initials }),
            el('canvas', { width: 64, height: 64, 'data-roster-photo': player.id, hidden: true })),
          el('span', { class: 'em-roster-name', text: player.nick }),
          el('small', { class: 'em-roster-seat', text: seat ? `${side.toUpperCase()}${seat}` : 'Без места' }));
      })) : el('p', { class: 'muted', text: 'Состав уточняется' }));
}

async function paintMatchRosterPhotos(details) {
  await loaded;
  if (!details.isConnected || !details.open) return;
  await Promise.all([...details.querySelectorAll('[data-roster-photo]')].map(async canvas => {
    const url = store.assets.photos[canvas.dataset.rosterPhoto];
    if (url) canvas.hidden = !await drawThumb(canvas, url, 'head');
  }));
}

function renderMatches() {
  const snapshot = panel().snapshot();
  const live = snapshot.matchKey;
  if (!initialRosterShown) {
    const first = draft.matches.find(match => live === JSON.stringify(['lan-match', match.id])) ||
      draft.matches.find(match => teamOf(match.a)?.players.some(player => player.nick) && teamOf(match.b)?.players.some(player => player.nick));
    if (first) {
      expandedMatches.add(first.id);
      initialRosterShown = true;
    }
  }
  const rows = draft.matches.map((match, index) => {
    const isLive = live === JSON.stringify(['lan-match', match.id]);
    const teamA = teamOf(match.a), teamB = teamOf(match.b);
    const ready = Boolean(teamA?.name && teamB?.name);
    const count = team => team?.players.filter(player => player.nick).length || 0;
    const rosters = el('details', {
      class: 'em-rosters', open: expandedMatches.has(match.id),
      ontoggle: () => {
        if (rosters.open) {
          expandedMatches.add(match.id);
          paintMatchRosterPhotos(rosters);
        } else expandedMatches.delete(match.id);
      }
    }, el('summary', { text: `Составы · ${count(teamA)} + ${count(teamB)}` }),
    el('div', { class: 'em-roster-grid' },
      matchRoster(teamA, 'a', isLive ? snapshot.playersA : null),
      matchRoster(teamB, 'b', isLive ? snapshot.playersB : null)));
    const time = el('input', { type: 'time', class: 'em-time', value: match.time, 'aria-label': 'Время',
      onchange: () => { match.time = time.value; commit(true); } });
    const stage = el('input', { class: 'em-stage', value: match.stage, title: match.stage, maxLength: 100, placeholder: 'Стадия', 'aria-label': 'Стадия',
      oninput: () => { match.stage = stage.title = stage.value; commit(); }, onchange: () => commit(true) });
    const format = el('select', { class: 'em-format', 'aria-label': 'Формат',
      onchange: () => { match.format = format.value; commit(true); } },
    ...MATCH_FORMATS.map(f => el('option', { value: f, text: f, selected: match.format === f })));
    return el('li', { class: `em-row${isLive ? ' live' : ''}`, 'data-match-id': match.id,
      'data-broadcast': lanStageBroadcast(match.stage) },
      el('span', { class: 'em-index', text: String(index + 1) }), time, stage,
      el('span', { class: 'em-teams' }, teamSelect(match, 'a'), el('span', { class: 'em-vs', text: 'vs' }), teamSelect(match, 'b')),
      format,
      isLive ? el('span', { class: 'em-live', text: '● В эфире' }) :
        el('button', { type: 'button', class: 'button small primary', text: '▶ В эфир', disabled: !ready,
          title: ready ? 'Сделать текущим матчем во вкладке «Эфир»' : 'Выбери обе команды', onclick: () => goLive(match.id) }),
      rosters);
  });
  $('lmList').replaceChildren(...(rows.length ? rows : [el('li', { class: 'lt-empty' },
    el('p', { text: 'Матчей пока нет.' }),
    el('p', { class: 'muted', text: '«2 полуфинала + финал» создаст сетку на четыре команды; «+ Матч» — по одному.' }))]));
  $('lmAdd').disabled = draft.matches.length >= LAN_LIMITS.matches;
}
function addMatch(stage = '', a = '', b = '') {
  if (draft.matches.length >= LAN_LIMITS.matches) return null;
  const match = { id: newId(), time: '', stage, a, b, format: EVENT?.veto?.format || 'BO3' };
  draft.matches.push(match);
  return match;
}
function goLive(matchId) {
  commit(true);
  const key = JSON.stringify(['lan-match', matchId]);
  const select = $('matchSelect');
  if (![...select.options].some(o => o.value === key)) return panel().toast('Матч не готов: выбери обе команды.');
  select.value = key;
  select.dispatchEvent(new Event('change'));
  showView('prep', true);
  panel().toast('Матч в эфире: рассади игроков по компам и отправь в OBS.');
}
// ---------- «Компы» ----------
const venuePcs = new Map();
const venueBroadcasts = [...new Set(EVENT?.seating?.flatMap(hall => hall.groups.map(group => group.broadcast)))].sort((a, b) => a - b);
const venueStorage = `oneshot-venue-broadcast-${EVENT?.slug}`;
let venuePc, venueAssignment, venueCopyLink;
let venueBrowserBroadcast = venueBroadcasts[0];

function setupVenueSeating() {
  if (!venueBroadcasts.length) return;
  try {
    const saved = Number(localStorage.getItem(venueStorage));
    if (venueBroadcasts.includes(saved)) venueBrowserBroadcast = saved;
  } catch { /* The browser can still use the selection in this session. */ }
  const broadcast = $('venueBroadcast');
  broadcast.replaceChildren(...venueBroadcasts.map(n => el('option', { value: String(n), text: `Трансляция ${n}` })));
  broadcast.addEventListener('change', () => {
    venueBrowserBroadcast = Number(broadcast.value);
    venuePc = undefined;
    panel().setVenueBroadcast(venueBrowserBroadcast);
    renderSeats();
  });
  const halls = EVENT.seating.map(hall => {
    const vr = hall.name === 'VR-зона';
    const groups = hall.groups.map(group => {
      const rowNumber = Math.floor((group.firstPc - 1) / LAN_SEATS) + 1;
      const indexes = Array.from({ length: LAN_SEATS }, (_, index) => index);
      if (!vr && rowNumber % 2 === 1) indexes.reverse();
      const pcs = indexes.map(index => {
        const pc = venuePcNumber(group, index), seat = group.side + (index + 1);
        const player = el('span', { class: 'venue-player-name' });
        const button = el('button', { type: 'button', class: 'venue-pc', 'data-pc': pc,
          'aria-label': `ПК ${pc}, трансляция ${group.broadcast}, место ${seat}`, 'aria-pressed': 'false',
          onclick: () => { venuePc = pc; renderSeats(); }
        }, el('span', { class: 'venue-pc-prefix', text: 'ПК' }),
        el('span', { class: 'venue-pc-number', text: String(pc) }),
        player);
        venuePcs.set(pc, { pc, index, seat, side: group.side.toLowerCase(), broadcast: group.broadcast, hall: hall.name, button, player });
        return button;
      });
      return el('div', { class: 'venue-row', 'data-broadcast': group.broadcast },
        el('span', { class: 'venue-row-label' }, el('strong', { text: `Ряд ${rowNumber}` }),
          el('span', { class: 'venue-row-room', text: `${rowNumber}row` }),
          el('span', { class: 'venue-broadcast-badge', text: `Трансляция ${group.broadcast} · ${group.side}` }),
          el('span', { class: 'venue-row-direction', text: !vr && rowNumber % 2 === 1 || group.reversed ? 'Номера ←' : 'Номера →' })),
        el('div', { class: 'venue-pcs' }, ...pcs));
    });
    const second = vr;
    return el('div', { class: `venue-hall ${second ? 'venue-hall--second' : 'venue-hall--main'}` },
      el('div', { class: 'venue-hall-head' },
        el('h4', { text: hall.name }),
        el('p', { text: second ? 'ПК 21–30 · 2 ряда по 5' : 'ПК 1–20 · 4 ряда по 5' }),
        el('p', { class: 'venue-viewpoint', text: second ? '← СМОТРИМ СО СТОРОНЫ СПРАВА' : 'СМОТРИМ СО СТОРОНЫ СЛЕВА →' })),
      ...groups);
  });
  $('venueHalls').append(...halls);
  $('venuePlayer').addEventListener('change', event => {
    if (venueAssignment) panel().assignPlayer(venueAssignment.side, venueAssignment.index, event.target.value);
  });
  $('venueCopy').addEventListener('click', () => { if (venueCopyLink) panel().copy(venueCopyLink); });
  $('venueSaveCameraId').addEventListener('click', () => {
    const id = $('venueCameraId').value.trim();
    if (!/^[A-Za-z0-9_]{1,64}$/.test(id)) return setStatus('ltStatus', 'ID: 1–64 латинских букв, цифр или знаков _.', true);
    const key = `PC${venuePc}`;
    draft.seatMap ||= {};
    draft.seatMap[key] = { ...draft.seatMap[key], id };
    commit(true);
    setStatus('ltStatus', `Для ПК ${venuePc} сохранён ID ${id}. Обнови ссылку вебки на этом ПК.`);
  });
  $('venueSeating').hidden = false;
}

function venueBroadcastFromPrefix(prefix) {
  // The event's distributed prefixes are tr + six characters + broadcast.
  const broadcast = Number(/^tr[a-z2-9]{6}([1-9])$/.exec(prefix)?.[1]);
  return venueBroadcasts.includes(broadcast) ? broadcast : null;
}

function webcamSetupUrl(link, lan) {
  return link?.push || '';
}

function renderVenueSeating(lan, snapshot, cameras, links) {
  if (!venuePcs.size) return;
  const shared = panel().sharedVenue();
  const fromPrefix = venueBroadcastFromPrefix(lan.prefix);
  const broadcast = shared ? panel().activeVenueBroadcast() : fromPrefix ?? venueBrowserBroadcast;
  $('venueBroadcast').value = String(broadcast);
  $('venueBroadcast').disabled = fromPrefix !== null || (shared && Boolean(panel().matchVenueBroadcast()));
  const matchBroadcast = lanStageBroadcast(snapshot.stage);
  const differentMatch = Boolean(matchBroadcast && matchBroadcast !== broadcast);
  const currentPlayers = { a: snapshot.playersA, b: snapshot.playersB };
  const bySeat = new Map(links.map(link => [link.pc ?? link.seat, link]));
  venuePc ??= [...venuePcs.values()].find(position => position.broadcast === broadcast).pc;
  for (const row of document.querySelectorAll('#venueHalls .venue-row'))
    row.classList.toggle('is-muted', Number(row.dataset.broadcast) !== broadcast);
  for (const position of venuePcs.values()) {
    const connected = position.broadcast === broadcast;
    position.button.classList.toggle('is-connected', connected);
    position.button.setAttribute('aria-pressed', String(position.pc === venuePc));
    const key = shared ? position.pc : position.seat;
    position.button.dataset.camera = shared || connected ? cameras.get(key) || 'none' : 'none';
    const nick = connected && !differentMatch ? currentPlayers[position.side][position.index]?.nick : '';
    const label = shared || connected ? bySeat.get(key)?.label : '';
    position.player.textContent = nick || label || position.seat;
    position.button.title = [`ПК ${position.pc}`, label, nick].filter(Boolean).join(' · ');
  }
  const selected = venuePcs.get(venuePc);
  const connected = selected.broadcast === broadcast;
  const team = connected && !differentMatch ? snapshot[selected.side] : null;
  const link = shared || connected ? bySeat.get(shared ? selected.pc : selected.seat) : null;
  $('venuePc').textContent = [`ПК ${selected.pc}`, link?.label].filter(Boolean).join(' · ');
  const context = [selected.hall, `Ряд ${Math.floor((selected.pc - 1) / LAN_SEATS) + 1}`, link?.room,
    `Трансляция ${selected.broadcast}`, selected.seat, team?.name];
  if (!connected) context.push(shared ? `Выбрана трансляция ${broadcast}` : `В этом браузере подключена трансляция ${broadcast}`);
  else if (differentMatch) context.push(`Выбран матч трансляции ${matchBroadcast}`);
  if (shared || (connected && !differentMatch)) {
    context.push(({ live: 'Вебка в эфире', wait: 'Проверяем вебку', off: 'Вебка вне эфира' })[cameras.get(shared ? selected.pc : selected.seat)]);
  }
  $('venueContext').textContent = context.filter(Boolean).join(' · ');
  $('venueCameraId').value = link?.id || '';
  venueAssignment = team?.players.length ? selected : null;
  venueCopyLink = webcamSetupUrl(link, lan);
  $('venueCopy').disabled = !venueCopyLink;
  const player = $('venuePlayer');
  player.disabled = !venueAssignment;
  const options = team?.players || [];
  const signature = JSON.stringify(options.map(p => [p.key, p.nick]));
  if (player.dataset.options !== signature) {
    player.replaceChildren(el('option', { value: '', text: 'Свободно' }),
      ...options.map(p => el('option', { value: p.key, text: p.nick })));
    player.dataset.options = signature;
  }
  player.value = team ? currentPlayers[selected.side][selected.index]?.key || '' : '';
}

function renderSeats() {
  const lan = panel().lan();
  if (document.activeElement !== $('seatsPrefix')) $('seatsPrefix').value = lan.prefix;
  if (document.activeElement !== $('seatsPassword')) $('seatsPassword').value = lan.password;
  $('seatsVenueRoom').hidden = !EVENT?.cameras?.room || panel().sharedVenue();
  $('seatsLauncher').hidden = !panel().sharedVenue() || Boolean(lan.password);
  if (document.activeElement?.classList.contains('seat-label')) return;
  const snapshot = panel().snapshot();
  const links = lan.prefix ? panel().seatLinks() : [];
  const knownLinks = panel().sharedVenue() ? panel().seatLinks(true) : links;
  const cameras = venuePcs.size ?
    new Map(knownLinks.map(link => [link.pc ?? link.seat, panel().cameraStatus?.(link.id)])) :
    new Map([...document.querySelectorAll('#teamGrid .player-row')].map(row => [
      row.dataset.dragSide.toUpperCase() + (Number(row.dataset.dragSlot) + 1), row.dataset.cam
    ]));
  renderVenueSeating(lan, snapshot, cameras, knownLinks);
  let live = 0;
  const bySeat = new Map(links.map(link => [link.seat, link]));
  const columns = ['a', 'b'].map((side, s) => el('div', { class: 'seat-column' },
    el('h3', { text: `${side.toUpperCase()} · ${(s ? snapshot.b : snapshot.a)?.name || (s ? 'вторая команда' : 'первая команда')}` }),
    ...Array.from({ length: LAN_SEATS }, (_, i) => {
      const seat = `${side.toUpperCase()}${i + 1}`;
      const link = bySeat.get(seat);
      const setupUrl = webcamSetupUrl(link, lan);
      const cam = cameras.get(link?.pc ?? seat) || 'none';
      const seatLabel = link?.pc ? `PC${link.pc}` : seat;
      if (cam === 'live') live++;
      const who = (s ? snapshot.playersB : snapshot.playersA)?.[i]?.nick || '';
      const label = el('input', { class: 'seat-label', value: link?.label || '', placeholder: 'Подпись ПК',
        maxLength: 24, autocomplete: 'off', 'aria-label': `Подпись компьютера ${seat}`,
        onchange: () => {
          draft.seatMap ||= {};
          draft.seatMap[seatLabel] = { ...draft.seatMap[seatLabel], label: label.value.trim() };
          commit(true);
        },
        onblur: () => requestAnimationFrame(renderSeats),
        onkeydown: event => { if (event.key === 'Enter') label.blur(); }
      });
      return el('div', { class: 'seat-card', 'data-seat': seat, 'data-seat-cam': cam },
        el('b', { class: 'seat-name', text: link?.pc ? `ПК ${link.pc}` : seat }),
        el('i', { class: 'seat-dot', 'aria-hidden': 'true' }),
        label,
        el('span', { class: 'seat-who', text: who || 'место свободно' }),
        el('code', { class: 'seat-link', text: setupUrl }),
        el('button', { type: 'button', class: 'copy-icon', text: '⧉', title: `Копировать ссылку места ${link?.seat || ''}`,
          'aria-label': `Копировать ссылку места ${link?.seat || ''}`, disabled: !link, onclick: () => panel().copy(setupUrl) }));
    })));
  $('seatGrid').replaceChildren(...columns);
  const watching = $('watchCams')?.checked;
  $('seatsWatch').setAttribute('aria-pressed', String(Boolean(watching)));
  $('seatsWatch').textContent = watching ? `Вебки: ${live} из 10 в эфире` : 'Следить за вебками';
  $('seatsDot').dataset.kind = watching ? (live === 10 ? 'good' : live ? 'wait' : 'bad') : '';
}
function changeSeats(prefix, password) {
  const lan = panel().lan();
  if (prefix === lan.prefix && password === lan.password) return;
  if (!/^[a-z0-9]{2,12}$/.test(prefix)) { renderSeats(); return panel().toast('Префикс: 2–12 латинских букв или цифр.'); }
  if (!window.confirm('Поменяются ссылки всех десяти компов: старые вкладки на местах перестанут попадать в эфир. Продолжить?')) { renderSeats(); return; }
  draft.prefix = prefix;
  draft.password = password;
  commit(true);
  panel().toast('Готово: открой новые ссылки мест на компах.');
}

// ---------- «Событие» ----------
const COLORS = [['accent', 'evAccent'], ['deep', 'evDeep'], ['black', 'evBlack']];
function fillEvent() {
  $('evName').value = draft.event.name;
  $('evName').placeholder = EVENT?.name || 'Название события';
  for (const [key, id] of COLORS) $(id).value = draft.event[key] || EVENT?.colors?.[key] || DEFAULT_COLORS[key];
}
async function paintPreview() {
  await loaded;
  const sample = everyone().find(x => store.assets.photos[x.player.id]) || everyone()[0];
  await drawCardPreview($('evPreview'), {
    team: sample?.team.name || 'Команда', nick: sample?.player.nick || 'Игрок',
    photo: sample ? store.assets.photos[sample.player.id] || '' : '', logo: sample ? store.assets.logos[sample.team.id] || '' : '', colors: palette()
  });
}
function exportEvent() {
  const { on, ...lan } = panel().lan();
  const file = { format: 'oneshot-event', v: 1, event: EVENT?.slug || '', saved: new Date().toISOString(), lan, assets: store.assets };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const link = el('a', { href: url, download: `${EVENT?.slug || 'event'}-${new Date().toISOString().slice(0, 10)}.oneshot.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  setStatus('evStatus', `Файл скачан: ${lan.teams.length} команд, ${Object.keys(store.assets.photos).length} фото, ${lan.matches.length} матчей.`);
}
let importingEvent = false;
async function applyRosterFile(data) {
  const {mergeEventRosters} = await import('./lan-event.js');
  if (!mergeEventRosters) throw Error('Импорт отдельных составов недоступен в этой версии LAN.');
  const merged = mergeEventRosters(draft, data, store.assets);
  if (!await store.save(merged.assets)) throw new Error('браузеру не хватило места для фото');
  draft = merged.lan;
  commit(true);
  draft = structuredClone(panel().lan());
  renderAll();
  return merged;
}

async function importEvent(file, rostersOnly = false) {
  if (importingEvent) return;
  importingEvent = $('evImport').disabled = $('evImportRosters').disabled = true;
  setStatus('evStatus', rostersOnly ? 'Добавляем составы…' : 'Загружаем событие…');
  try {
    if (!file || file.size > 60 * 1024 * 1024) throw new Error('нужен файл события до 60 МБ');
    const data = JSON.parse(await file.text());
    if (data?.format !== 'oneshot-event' || data.v !== 1 || !data.lan || typeof data.lan !== 'object') throw new Error('это не файл события Oneshot');
    await loaded;
    if (rostersOnly) {
      const merged = await applyRosterFile(data);
      const count = merged.added ? `Добавлено игроков: ${merged.added}.` : 'Составы обновлены.';
      const warning = merged.warnings.length ? ` Не поместились: ${merged.warnings.join(', ')}.` : '';
      setStatus('evStatus', count + warning, Boolean(warning));
      return;
    }
    const assets = normalizeAssets(data.assets);
    const teams = Array.isArray(data.lan.teams) ? data.lan.teams.length : 0;
    if (!window.confirm(`Заменить событие в этом браузере? В файле: ${teams} команд, ${Object.keys(assets.photos).length} фото. Текущие команды, фото и матчи пропадут.`)) {
      setStatus('evStatus', '');
      return;
    }
    if (!await store.save(assets)) throw new Error('браузеру не хватило места для фото');
    draft = structuredClone({ ...data.lan, on: true });
    commit(true);
    draft = structuredClone(panel().lan()); // what app.js kept: checked and cleaned
    renderAll();
    setStatus('evStatus', `Событие загружено: ${draft.teams.length} команд, ${Object.keys(store.assets.photos).length} фото.`);
  } catch (error) { setStatus('evStatus', `Не загрузилось: ${error.message}.`, true); }
  finally { importingEvent = $('evImport').disabled = $('evImportRosters').disabled = false; }
}

async function loadDefaultRosters() {
  if (!EVENT?.rosterAsset) return;
  const marker = `oneshot-lan-rosters-${EVENT.slug}`;
  try { if (localStorage.getItem(marker) === EVENT.rosterAsset) return; }
  catch { /* The merge can still run when storage is disabled. */ }
  try {
    const response = await fetch('/' + EVENT.rosterAsset, { signal: AbortSignal.timeout(35000) });
    if (!response.ok) throw new Error('файл составов недоступен');
    const data = await response.json();
    if (data?.format !== 'oneshot-event' || data.v !== 1 || !Array.isArray(data.lan?.teams)) throw new Error('повреждён файл составов');
    await loaded;
    if (importingEvent) return;
    importingEvent = $('evImport').disabled = $('evImportRosters').disabled = true;
    try {
      const merged = await applyRosterFile(data);
      if (merged.warnings.length) setStatus('evStatus', `Не поместились: ${merged.warnings.join(', ')}.`, true);
      else localStorage.setItem(marker, EVENT.rosterAsset);
    } finally { importingEvent = $('evImport').disabled = $('evImportRosters').disabled = false; }
  } catch (error) {
    setStatus('evStatus', `Автозагрузка составов: ${error.message}. Можно обновить страницу или добавить составы из файла.`, true);
  }
}
async function clearEvent() {
  if (!window.confirm('Очистить событие в этом браузере: все команды, фото, лого и матчи? Ссылки компов останутся.')) return;
  draft.teams = [];
  draft.matches = [];
  commit(true);
  await store.save({});
  renderAll();
  setStatus('evStatus', 'Событие очищено.');
}

function renderAll() {
  fillEvent();
  renderTeams();
  renderMatches();
  renderSeats();
  paintLogos();
  paintPreview();
}

// ---------- wiring ----------
function start() {
  if (document.documentElement.dataset.game && EVENT?.slug) {
    $('seatsLauncher').href = `/pc?game=${encodeURIComponent(document.documentElement.dataset.game)}&event=${encodeURIComponent(EVENT.slug)}`;
  }
  const nameplates = EVENT?.nameplatesAsset ||
    (/^trudovye-rezervy-(?:dota2|cs2)$/.test(EVENT?.slug || '') ? 'assets/events/trudovye-rezervy/obs-nameplates-2026.zip' : '');
  if (nameplates) {
    const download = $('ltNameplates');
    download.href = '/' + nameplates;
    download.hidden = false;
  }
  $('ltAddTeam').addEventListener('click', addTeam);
  $('ltPickZip').addEventListener('click', () => $('ltZip').click());
  $('ltPickFolder').addEventListener('click', () => $('ltFolder').click());
  $('ltZip').addEventListener('change', async () => {
    const file = $('ltZip').files[0];
    $('ltZip').value = '';
    if (!file) return;
    try {
      setStatus('ltStatus', 'Открываем архив…');
      await importFiles(await readZip(await file.arrayBuffer()));
    } catch (error) { setStatus('ltStatus', error.message, true); }
  });
  $('ltFolder').addEventListener('change', async () => {
    const files = [...$('ltFolder').files].map(file => ({ path: file.webkitRelativePath || file.name, size: file.size, blob: async () => file }));
    $('ltFolder').value = '';
    if (files.length) await importFiles(files);
  });
  $('ltImage').addEventListener('change', () => {
    const file = $('ltImage').files[0];
    $('ltImage').value = '';
    if (file && pickTarget) setImage(pickTarget, file);
  });
  // Ctrl+V on a focused logo or photo square.
  document.addEventListener('paste', event => {
    const target = document.activeElement?.closest?.('[data-slot-kind]');
    const file = [...(event.clipboardData?.files || [])][0];
    if (!target || !file) return;
    event.preventDefault();
    setImage({ kind: target.dataset.slotKind, id: target.dataset.slotId }, file);
  });

  $('lmAdd').addEventListener('click', () => { addMatch(); commit(true); renderMatches(); });
  if (EVENT?.schedule?.length) {
    $('lmAddSchedule').hidden = false;
    $('lmAddSchedule').addEventListener('click', () => {
      const next = mergeLanSchedule(draft, EVENT.schedule, EVENT.veto.format);
      const added = next.matches.length - draft.matches.length;
      if (!added) return panel().toast('Нет новых матчей для добавления.');
      draft = next;
      commit(true);
      renderTeams();
      renderMatches();
      panel().toast(`Добавлено матчей: ${added}.`);
    });
  }
  $('lmTemplate').addEventListener('click', () => {
    if (draft.matches.length && !window.confirm('Добавить полуфиналы и финал к уже записанным матчам?')) return;
    const named = draft.teams.filter(t => t.name);
    TEMPLATE.forEach((stage, i) => addMatch(stage, i < 2 ? named[i * 2]?.id || '' : '', i < 2 ? named[i * 2 + 1]?.id || '' : ''));
    commit(true);
    renderMatches();
  });

  setupPortraitCatalog();
  setupVenueSeating();
  $('seatsWatch').addEventListener('click', () => { $('watchCams').click(); renderSeats(); });
  $('seatsCopyAll').addEventListener('click', () => {
    const lan = panel().lan();
    if (!lan.prefix) return;
    const broadcast = venueBroadcastFromPrefix(lan.prefix) ?? venueBrowserBroadcast;
    const pcs = new Map([...venuePcs.values()]
      .filter(position => position.broadcast === broadcast)
      .map(position => [position.seat, position.pc]));
    const links = panel().seatLinks(true).sort((a, b) => (a.pc || 0) - (b.pc || 0));
    panel().copy(links.map(link => {
      const pc = link.pc ?? pcs.get(link.seat);
      const place = pc ? `ПК ${pc} · ${link.seat}` : link.seat;
      return `${place}${link.label ? ` (${link.label})` : ''}: ${webcamSetupUrl(link, lan)}`;
    }).join('\n'));
  });
  $('seatsPrefix').addEventListener('change', () => changeSeats($('seatsPrefix').value.trim().toLowerCase(), panel().lan().password));
  $('seatsPassword').addEventListener('change', () => changeSeats(panel().lan().prefix, $('seatsPassword').value));
  $('seatsNewPrefix').addEventListener('click', () => changeSeats(newLanPrefix(random(4)), panel().lan().password));
  $('seatsVenueRoom').addEventListener('click', () => changeSeats(EVENT.cameras.room, ''));
  const updateSeatsWhenVisible = () => { if (!$('seatsView').hidden) renderSeats(); };
  if (venuePcs.size) document.addEventListener('oneshot:seat-cameras', updateSeatsWhenVisible);
  else {
    new MutationObserver(updateSeatsWhenVisible)
      .observe($('teamGrid'), { subtree: true, attributes: true, attributeFilter: ['data-cam'] });
  }

  $('evName').addEventListener('input', () => { draft.event.name = $('evName').value; commit(); });
  $('evName').addEventListener('change', () => commit(true));
  for (const [key, id] of COLORS) $(id).addEventListener('input', () => {
    draft.event[key] = $(id).value.toLowerCase() === (EVENT?.colors?.[key] || DEFAULT_COLORS[key]) ? '' : $(id).value;
    commit();
    paintPreview();
  });
  $('evColorsReset').addEventListener('click', () => {
    for (const [key] of COLORS) draft.event[key] = '';
    commit(true);
    fillEvent();
    paintPreview();
  });
  $('evExport').addEventListener('click', exportEvent);
  $('evImport').addEventListener('click', () => $('evFile').click());
  $('evFile').addEventListener('change', () => { const file = $('evFile').files[0]; $('evFile').value = ''; if (file) importEvent(file); });
  $('evImportRosters').addEventListener('click', () => $('evRosterFile').click());
  $('evRosterFile').addEventListener('change', () => { const file = $('evRosterFile').files[0]; $('evRosterFile').value = ''; if (file) importEvent(file, true); });
  $('evClear').addEventListener('click', clearEvent);

  document.addEventListener('oneshot:change', () => { paintLogos(); if (!$('seatsView').hidden) renderSeats(); });
  document.addEventListener('oneshot:view', event => {
    if (event.detail === 'matches') renderMatches();
    if (event.detail === 'seats') renderSeats();
    if (event.detail === 'event') paintPreview();
  });
  applyEvent();
  renderAll();
  loadDefaultRosters();
}
if (panel().lan().on) start();
