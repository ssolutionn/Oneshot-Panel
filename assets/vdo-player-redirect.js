import { resolvePlayerLink } from './vdo-player-links.js';

resolvePlayerLink(location.origin, location.hash.slice(1)).then(
  target => location.replace(target),
  () => { document.getElementById('vdoStatus').textContent = 'Ссылка недоступна. Попроси организатора повторно отправить ссылку на камеру.'; }
);
