const params = new URLSearchParams(location.search);
const key = params.get('player'), fileId = params.get('file'), asset = params.get('asset');
const portrait = document.getElementById('portrait');
function showPortrait(url) {
  portrait.addEventListener('load', () => { portrait.hidden = false; }, { once:true });
  portrait.src = url;
}
if (/^[\w-]{20,100}$/.test(fileId || '')) {
  showPortrait('https://lh3.googleusercontent.com/d/' + fileId);
} else if (/^[a-f0-9]{16}\.webp$/.test(asset || '')) {
  showPortrait('./portraits/' + asset);
} else if (key) {
  try {
    const response = await fetch('./portraits.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Portrait catalog unavailable');
    const catalog = await response.json();
    const file = Object.hasOwn(catalog, key) ? catalog[key] : '';
    if (/^[a-f0-9]{16}\.webp$/.test(file)) {
      showPortrait('./portraits/' + file);
    }
  } catch { /* The scene still shows its separate background source. */ }
}
