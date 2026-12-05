import {
  cameraCss, cameraGeometry, cameraSourceSize, cameraViewUrl,
  normalizeCamera, turnCameraPlacement
} from '../core.js';

const $ = id => document.getElementById(id);
const CAMERA_STORE = 'oneshot-camera-settings-v1';
const PORTRAIT_STORE = 'oneshot-camera-portrait-v1';

function savedObject(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function setupVenueCameraPreview() {
  const dialog = $('venuePreviewDialog');
  const stage = $('venuePreviewStage');
  const frame = window.oneshotEvent?.cameras?.frame || 'wide';
  let place, camera, iframe;

  function key() {
    const base = JSON.stringify(['lan', place.id]);
    return savedObject(PORTRAIT_STORE)[base] === place.id ? `${base}:portrait` : base;
  }

  function transform() {
    if (!iframe || !place) return;
    const scale = stage.getBoundingClientRect().width / 1920;
    const geometry = cameraGeometry({ camera }, frame, true);
    const source = cameraSourceSize(camera);
    iframe.style.width = `${source.width}px`;
    iframe.style.height = `${source.height}px`;
    iframe.style.transform = `translate(${geometry.x * scale}px, ${geometry.y * scale}px) ` +
      `rotate(${geometry.rotation}deg) scale(${geometry.width * scale / source.width}, ${geometry.height * scale / source.height})`;
  }

  function render() {
    if (!place) return;
    $('venuePreviewRotation').value = String(camera.rotation);
    $('venuePreviewZoom').value = String(Math.round(camera.zoom * 100));
    $('venuePreviewZoomValue').value = `${Math.round(camera.zoom * 100)}%`;
    $('venuePreviewPanX').value = String(camera.panX);
    $('venuePreviewPanY').value = String(camera.panY);
    transform();
    iframe?.contentWindow?.postMessage({ style: cameraCss(camera, frame, true) }, 'https://vdo.ninja');
  }

  function save(patch) {
    if (!place) return;
    const next = normalizeCamera({ ...camera, ...patch });
    if ('rotation' in patch && camera.placement && !('placement' in patch))
      next.placement = turnCameraPlacement(camera.placement, camera.rotation, next.rotation);
    camera = next;
    const settings = savedObject(CAMERA_STORE);
    settings[key()] = camera;
    try {
      localStorage.setItem(CAMERA_STORE, JSON.stringify(settings));
      $('venuePreviewHint').textContent = 'Кадр сохранён в этом браузере. В панели нажми «Отправить в OBS», чтобы применить его в эфире.';
    } catch {
      $('venuePreviewHint').textContent = 'Кадр виден здесь, но браузер не разрешил сохранить настройки.';
    }
    render();
  }

  function open(nextPlace) {
    place = nextPlace;
    stage.dataset.camera = place.button?.dataset.camera || 'wait';
    camera = normalizeCamera(savedObject(CAMERA_STORE)[key()]);
    $('venuePreviewHeading').textContent = `Просмотр и кадр · ПК ${place.pc}`;
    $('venuePreviewMeta').textContent = `${place.room} · Трансляция ${place.broadcast} · ${place.seat}`;
    $('venuePreviewHint').textContent = 'Предпросмотр без звука. Кадр сохраняется в этом браузере для следующей отправки в OBS.';
    iframe = document.createElement('iframe');
    iframe.title = `Вебка ПК ${place.pc}`;
    iframe.allow = 'autoplay';
    iframe.referrerPolicy = 'no-referrer';
    iframe.src = cameraViewUrl({ id: place.id, room: place.room, camera }, {}, frame, true) + '&noaudio';
    iframe.addEventListener('load', render);
    stage.replaceChildren(iframe);
    dialog.showModal();
    requestAnimationFrame(render);
  }

  $('venuePreviewClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    iframe?.remove();
    iframe = null;
    place = null;
  });
  new ResizeObserver(transform).observe(stage);
  $('venuePreviewRotation').addEventListener('change', event => save({ rotation: Number(event.target.value) }));
  $('venuePreviewZoom').addEventListener('input', event => save({ zoom: Number(event.target.value) / 100 }));
  $('venuePreviewPanX').addEventListener('input', event => save({ panX: Number(event.target.value) }));
  $('venuePreviewPanY').addEventListener('input', event => save({ panY: Number(event.target.value) }));
  $('venuePreviewReset').addEventListener('click', () => save({ rotation: 0, panX: 50, panY: 50, zoom: 1, placement: null }));
  return {
    open,
    updateStatus(id, status) {
      if (place?.id === id) stage.dataset.camera = status;
    }
  };
}
