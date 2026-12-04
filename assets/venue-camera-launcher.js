import { lanSeatLinks } from '../core.js';

const event = window.oneshotEvent;
const status = document.getElementById('cameraLaunchStatus');
const hallList = document.getElementById('venueCameraHalls');
const rows = event?.seating?.flatMap(hall => hall.groups) || [];
const prefix = event?.cameras?.room;

if (!prefix || !rows.length) {
  status.textContent = 'Для этого события ссылки по номерам ПК недоступны.';
} else {
  const links = lanSeatLinks({ prefix }, rows);
  const pc = Number(location.pathname.match(/^\/([1-9]\d?)\/?$/)?.[1]);
  const link = links.find(place => place.pc === pc);
  const storageKey = `oneshot-camera-pc-${event.slug}`;
  if (link) {
    status.textContent = `Открываем вебку ПК ${pc}…`;
    try { localStorage.setItem(storageKey, String(pc)); } catch { /* The link works without storage. */ }
    location.replace(link.push);
  } else {
    const last = document.getElementById('openLastPc');
    let remembered = 0;
    try { remembered = Number(localStorage.getItem(storageKey)); } catch { /* Show the list on every visit. */ }
    if (links.some(place => place.pc === remembered)) {
      last.href = `/${remembered}`;
      last.textContent = `Открыть вебку ПК ${remembered}`;
      last.hidden = false;
    }

    for (const hall of event.seating) {
      const section = document.createElement('section');
      const heading = document.createElement('h2');
      heading.textContent = hall.name;
      const grid = document.createElement('div');
      grid.className = 'venue-launcher-grid';
      for (const place of lanSeatLinks({ prefix }, hall.groups)) {
        const button = document.createElement('a');
        button.className = 'button';
        button.href = `/${place.pc}`;
        button.textContent = String(place.pc);
        button.setAttribute('aria-label', `ПК ${place.pc}`);
        grid.append(button);
      }
      section.append(heading, grid);
      hallList.append(section);
    }
  }
}
