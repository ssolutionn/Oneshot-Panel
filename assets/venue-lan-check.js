const VDO_ORIGIN = 'https://vdo.ninja';
const POLL = 2000;
const INITIAL_WAIT = 18000;
const VIDEO_TIMEOUT = 8000;

export function setupVenueLanCheck(links, broadcast) {
  const $ = id => document.getElementById(id);
  const grid = $('venueLanGrid');
  const toggle = $('venueLanToggle');
  const counter = $('venueLanCount');
  let entries = [], timer, started, run = 0;

  document.querySelector('.venue-launcher h1').textContent = `ЛАН · Трансляция ${broadcast}`;
  $('cameraLaunchStatus').textContent = 'Запусти проверку на компьютере с OBS. Статус подтверждается по полученным видеокадрам.';
  $('venueLanCheck').hidden = false;

  function paint() {
    const now = performance.now();
    let up = 0;
    for (const entry of entries) {
      const live = entry.lastVideo && now - entry.lastVideo < VIDEO_TIMEOUT;
      if (live) up++;
      const state = live ? 'live' : now - started < INITIAL_WAIT ? 'wait' : 'off';
      entry.status.dataset.camera = state;
      const text = { live: 'Получаем по ЛАН', wait: 'Ждём видеокадры', off: 'Нет видеокадров' }[state];
      if (entry.status.textContent !== text) entry.status.textContent = text;
    }
    const text = `${up} из ${links.length} камер по ЛАН`;
    if (counter.textContent !== text) counter.textContent = text;
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
    entries = [];
    grid.replaceChildren();
    toggle.textContent = 'Начать проверку';
    counter.textContent = '';
  }

  function start() {
    const attempt = ++run;
    started = performance.now();
    entries = links.map(link => {
      const card = document.createElement('article');
      card.className = 'venue-hall venue-lan-camera';
      const heading = document.createElement('h2');
      heading.textContent = `ПК ${link.pc} · ${link.seat}`;
      const frame = document.createElement('iframe');
      const url = new URL(link.view);
      url.searchParams.set('noaudio', '');
      url.searchParams.set('bitrate', '350');
      frame.src = url.href;
      frame.allow = 'autoplay';
      frame.title = heading.textContent;
      const status = document.createElement('p');
      card.append(heading, frame, status);
      grid.append(card);
      return { link, frame, status, token: `lan-${attempt}-${link.pc}`, lastVideo: 0, frames: 0 };
    });
    const poll = () => {
      for (const entry of entries) entry.frame.contentWindow?.postMessage({
        getStats: true, streamID: entry.link.id, cib: entry.token
      }, VDO_ORIGIN);
      paint();
    };
    timer = setInterval(poll, POLL);
    toggle.textContent = 'Остановить проверку';
    poll();
  }

  window.addEventListener('message', event => {
    if (event.origin !== VDO_ORIGIN) return;
    const entry = entries.find(item => event.source === item.frame.contentWindow);
    if (!entry || !event.data) return;
    if (event.data.action === 'view-connection' && event.data.value === false) {
      entry.lastVideo = entry.frames = 0;
    } else if (entry.token === event.data.cib && event.data.stats && typeof event.data.stats === 'object') {
      const tracks = Object.values(event.data.stats).filter(track => track && typeof track === 'object');
      const frames = Math.max(0, ...tracks.flatMap(track => [track._framesDecoded, track._decodeFrames, track.framesDecoded]).filter(Number.isFinite));
      const fps = tracks.some(track => track.FPS > 0 && track._frameWidth > 0 && track._frameHeight > 0);
      if (frames > entry.frames || fps) entry.lastVideo = performance.now();
      entry.frames = frames;
    } else return;
    paint();
  });
  toggle.addEventListener('click', () => { if (timer) stop(); else start(); });
  window.addEventListener('pagehide', stop);
}
