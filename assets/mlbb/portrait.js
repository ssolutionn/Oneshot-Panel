const key = new URLSearchParams(location.search).get('player');
if (key) {
  try {
    const response = await fetch('./portraits.json');
    if (!response.ok) throw new Error('Portrait catalog unavailable');
    const catalog = await response.json();
    const file = Object.hasOwn(catalog, key) ? catalog[key] : '';
    if (/^[a-f0-9]{16}\.webp$/.test(file)) {
      const portrait = document.getElementById('portrait');
      portrait.addEventListener('load', () => { portrait.hidden = false; }, { once:true });
      portrait.src = './portraits/' + file;
    }
  } catch { /* The scene still shows its separate background source. */ }
}
