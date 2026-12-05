import { LAN_SEATS, lanSeatLinks, lanStageBroadcast, venueCameraRows, venuePcNumber } from '../core.js';
import { CamWatch } from '../vdo.js';
import { setupVenueCameraPreview } from './venue-camera-preview.js';

const $ = id => document.getElementById(id);
const event = window.oneshotEvent;
const prefix = event?.cameras?.room;
const rows = venueCameraRows(event);
const storageKey = `oneshot-camera-pc-${event?.slug}`;
const pc = Number(location.pathname.match(/^\/([1-9]\d?)\/?$/)?.[1]);
const cameraLinks = prefix && rows.length ? lanSeatLinks({ prefix }, rows) : [];
const shortcut = cameraLinks.find(place => place.pc === pc);
const cameraStates = { wait: 'Проверяем вебку', live: 'Вебка подключена', off: 'Вебка не подключена' };

if (shortcut) {
  $('cameraLaunchStatus').textContent = `Открываем вебку ПК ${pc}…`;
  try { localStorage.setItem(storageKey, String(pc)); } catch { /* The link works without storage. */ }
  location.replace(shortcut.push);
} else if (cameraLinks.length) {
  mountMap();
} else {
  $('cameraLaunchStatus').textContent = 'Для этого события ссылки по номерам ПК недоступны.';
}

function mountMap() {
  const places = new Map(cameraLinks.map(link => [link.pc, link]));
  const broadcast = $('cameraBroadcast');
  const matchPicker = $('cameraMatch');
  const preview = setupVenueCameraPreview();
  const selectedMatches = new Map();
  const halls = [];
  let selected, matchBroadcast, matches = [];

  function showRemembered() {
    let pc = 0;
    try { pc = Number(localStorage.getItem(storageKey)); } catch { /* The map works without storage. */ }
    return pc;
  }

  function showTeam() {
    const match = matches.find(item => item.id === matchPicker.value);
    const team = selected.seat.startsWith('A') ? match?.team1 : match?.team2;
    $('cameraTeam').textContent = team ? `На этом месте играет ${team}` : match ? 'Команда на этом месте уточняется.' : '';
  }

  function showCameraStatus() {
    const state = selected.button.dataset.camera;
    const label = $('cameraPcStatus');
    if (label.textContent !== cameraStates[state]) label.textContent = cameraStates[state];
    label.dataset.camera = state;
  }

  function selectPlace(place) {
    if (broadcast.value && Number(broadcast.value) !== place.broadcast) {
      broadcast.value = String(place.broadcast);
      highlightBroadcast();
    }
    selected?.button.setAttribute('aria-pressed', 'false');
    selected = place;
    place.button.setAttribute('aria-pressed', 'true');
    $('cameraPc').textContent = `ПК ${place.pc}`;
    $('cameraPcLocation').textContent = `${place.hall} · Ряд ${place.rowNumber} (${place.room}) · Трансляция ${place.broadcast} · ${place.seat}`;
    $('cameraDirectUrl').textContent = place.push.replace(/^https:\/\//, '');
    $('cameraCopyStatus').textContent = '';
    if (matchBroadcast !== place.broadcast) {
      matchBroadcast = place.broadcast;
      matches = (event.schedule || []).filter(match => lanStageBroadcast(match.stage) === matchBroadcast);
      matchPicker.replaceChildren(...matches.map(match => {
        const day = match.stage.match(/^\d{2}\.\d{2}/)?.[0];
        const names = [match.team1 || 'Команда уточняется', match.team2 || 'Команда уточняется'];
        return new Option([day, match.time, names.join(' — ')].filter(Boolean).join(' · '), match.id);
      }));
      if (selectedMatches.has(matchBroadcast)) matchPicker.value = selectedMatches.get(matchBroadcast);
      matchPicker.parentElement.hidden = !matches.length;
    }
    showTeam();
    showCameraStatus();
  }

  for (const number of [...new Set(rows.map(row => row.broadcast))].sort((a, b) => a - b)) {
    broadcast.add(new Option(`Трансляция ${number}`, String(number)));
  }
  for (const hall of event.seating) {
    const vr = hall.name === 'VR-зона';
    const section = document.createElement('section');
    section.className = `venue-hall ${vr ? 'venue-hall--second' : 'venue-hall--main'}`;
    const header = document.createElement('div');
    header.className = 'venue-hall-head';
    const orientation = document.createElement('span');
    orientation.className = 'venue-hall-orientation';
    orientation.textContent = vr ? 'СПРАВА · VR-ЗОНА' : 'СЛЕВА · КИБЕРЗОНА';
    const heading = document.createElement('h2');
    heading.textContent = hall.name;
    const range = document.createElement('p');
    range.textContent = vr ? 'ПК 21–30 · 2 ряда по 5' : 'ПК 1–20 · 4 ряда по 5';
    const viewpoint = document.createElement('p');
    viewpoint.className = 'venue-viewpoint';
    viewpoint.textContent = vr ? '← СМОТРИМ СО СТОРОНЫ СПРАВА' : 'СМОТРИМ СО СТОРОНЫ СЛЕВА →';
    header.append(orientation, heading, range, viewpoint);
    section.append(header);
    const groups = hall.groups.map(group => {
      const rowNumber = Math.floor((group.firstPc - 1) / LAN_SEATS) + 1;
      const row = document.createElement('div');
      row.className = 'venue-row';
      row.dataset.broadcast = group.broadcast;
      const label = document.createElement('span');
      label.className = 'venue-row-label';
      const rowTitle = document.createElement('strong');
      rowTitle.textContent = `Ряд ${rowNumber}`;
      const rowDetails = document.createElement('span');
      rowDetails.className = 'venue-row-room';
      rowDetails.textContent = `${rowNumber}row`;
      const broadcastBadge = document.createElement('span');
      broadcastBadge.className = 'venue-broadcast-badge';
      broadcastBadge.textContent = `Трансляция ${group.broadcast} · ${group.side}`;
      const direction = document.createElement('span');
      direction.className = 'venue-row-direction';
      direction.textContent = !vr && rowNumber % 2 === 1 ? 'Номера ←' : group.reversed ? 'Номера ←' : 'Номера →';
      label.append(rowTitle, rowDetails, broadcastBadge, direction);
      const grid = document.createElement('div');
      grid.className = 'venue-pcs';
      const indexes = Array.from({ length: LAN_SEATS }, (_, i) => i);
      if (!vr && rowNumber % 2 === 1) indexes.reverse();
      for (const i of indexes) {
        const place = places.get(venuePcNumber(group, i));
        const button = document.createElement('button');
        button.className = 'venue-pc';
        button.type = 'button';
        button.dataset.pc = place.pc;
        button.dataset.camera = 'wait';
        button.setAttribute('aria-label', `ПК ${place.pc}, трансляция ${group.broadcast}, место ${place.seat}`);
        button.setAttribute('aria-pressed', 'false');
        const number = document.createElement('strong');
        number.className = 'venue-pc-number';
        number.textContent = place.pc;
        const prefix = document.createElement('span');
        prefix.className = 'venue-pc-prefix';
        prefix.textContent = 'ПК';
        const dot = document.createElement('i');
        dot.className = 'seat-dot';
        dot.setAttribute('aria-hidden', 'true');
        const seat = document.createElement('span');
        seat.className = 'venue-player-name';
        seat.textContent = place.seat;
        button.append(prefix, number, dot, seat);
        Object.assign(place, { button, hall: hall.name, broadcast: group.broadcast, rowNumber });
        button.addEventListener('click', () => {
          selectPlace(place);
          if (matchMedia('(max-width: 760px)').matches) $('cameraPc').scrollIntoView({ block: 'nearest' });
        });
        grid.append(button);
      }
      row.append(label, grid);
      section.append(row);
      return row;
    });
    halls.push({ section, groups });
    $('venueCameraHalls').append(section);
  }

  function highlightBroadcast() {
    const channel = Number(broadcast.value);
    for (const { section, groups } of halls) {
      for (const group of groups) group.classList.toggle('is-muted', Boolean(channel && Number(group.dataset.broadcast) !== channel));
    }
  }
  broadcast.addEventListener('change', () => {
    highlightBroadcast();
    const channel = Number(broadcast.value);
    if (channel && channel !== selected.broadcast) {
      selectPlace([...places.values()].find(place => place.broadcast === channel));
    }
  });
  matchPicker.addEventListener('change', () => {
    selectedMatches.set(matchBroadcast, matchPicker.value);
    showTeam();
  });
  $('cameraCopy').addEventListener('click', async () => {
    const url = selected.push;
    try {
      await navigator.clipboard.writeText(url);
      if (selected.push === url) $('cameraCopyStatus').textContent = 'Ссылка скопирована.';
    } catch {
      if (selected.push === url) $('cameraCopyStatus').textContent = url;
    }
  });
  $('cameraStart').addEventListener('click', () => preview.open(selected));
  window.addEventListener('storage', e => { if (e.key === storageKey) showRemembered(); });
  selectPlace(places.get(showRemembered()) || cameraLinks[0]);
  $('venueCameraMap').hidden = false;

  const watch = new CamWatch((live, checking) => {
    for (const place of places.values()) {
      const state = live.has(place.id) ? 'live' : checking.has(place.id) ? 'wait' : 'off';
      place.button.dataset.camera = state;
      preview.updateStatus(place.id, state);
      place.button.title = `ПК ${place.pc} · ${cameraStates[state]}`;
    }
    const counter = $('venueCameraCount');
    const text = checking.size ? `Проверяем вебки · ${live.size} из ${places.size} подключено` : `Вебки подключены: ${live.size} из ${places.size}`;
    if (counter.textContent !== text) counter.textContent = text;
    showCameraStatus();
  });
  const rooms = new Map();
  for (const link of cameraLinks) {
    const room = link.room || prefix;
    const group = rooms.get(room) || { room, ids: [] };
    group.ids.push(link.id);
    rooms.set(room, group);
  }
  watch.watch([...rooms.values()]);
}
