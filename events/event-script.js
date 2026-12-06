// The event of an address, for the page: event.js sets window.oneshotEvent and
// data-kind/data-event on <html> before the first paint, so an event's address
// never shows another event's tabs (CSS and the panel read them). The manifest
// holds no secrets; the page gets only what it shows.
import { MODULES, loadEvent } from './schema.js';
import { MLBB_SOURCE } from '../core.js';
import dota from './dota2/event.json' with { type: 'json' };
import reservesDota from './trudovye-rezervy-dota2/event.json' with { type: 'json' };
import reservesCs2 from './trudovye-rezervy-cs2/event.json' with { type: 'json' };

const SLUG = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
export const DEFAULT_EVENT = 'cyberclash';

// Which event an address is: the slug asked for, else a folder named like the
// branch being built (Cloudflare Pages: branch reu → events/reu), else CyberClash.
export function eventSlug({ slug = '', branch = '', exists = () => false } = {}) {
  if (slug) {
    if (!SLUG.test(slug) || !exists(slug)) throw new Error(`Нет события ${slug}: нужна папка events/${slug}/ с event.json`);
    return slug;
  }
  return SLUG.test(branch) && exists(branch) ? branch : DEFAULT_EVENT;
}

function pageEvent(event) {
  return {
    slug: event.slug, name: event.name, short: event.short, kind: event.kind,
    modules: Object.fromEntries(MODULES.map(m => [m.id, event.modules[m.id]])),
    colors: event.brand.colors, veto: event.veto, cameras: event.cameras,
    ...(event.schedule.length ? { schedule: event.schedule } : {}),
    ...(event.rosterAsset ? { rosterAsset: event.rosterAsset } : {}),
    ...(event.portraitCatalog ? { portraitCatalog: event.portraitCatalog } : {}),
    ...(event.nameplatesAsset ? { nameplatesAsset: event.nameplatesAsset } : {}),
    ...(event.seating ? { seating: event.seating } : {})
  };
}

const mlbb = {
  slug: 'women-cyberclash-mlbb', name: 'Women’s CyberClash MLBB', kind: 'sheets',
  modules: { veto: false },
  source: {
    type: 'sheets',
    roster: { id: MLBB_SOURCE.id, gid: MLBB_SOURCE.gid },
    schedule: { id: MLBB_SOURCE.scheduleId, gid: MLBB_SOURCE.scheduleGid, playoffsGid: MLBB_SOURCE.playoffsGid }
  },
  cameras: { frame: 'wide' }
};

export function eventScript(manifest) {
  const event = loadEvent(manifest);
  const root = 'document.documentElement.dataset';
  const script = `window.oneshotEvent=Object.freeze(${JSON.stringify(pageEvent(event))});` +
    `${root}.event=${JSON.stringify(event.slug)};${root}.kind=${JSON.stringify(event.kind)};\n`;
  if (event.slug !== DEFAULT_EVENT) return script;
  const profiles = { mlbb: pageEvent(loadEvent(mlbb)), dota2: pageEvent(loadEvent(dota)) };
  const builtins = {
    dota2: { 'trudovye-rezervy-dota2': pageEvent(loadEvent(reservesDota)) },
    cs2: { 'trudovye-rezervy-cs2': pageEvent(loadEvent(reservesCs2)) }
  };
  return script + `{
    const params = new URLSearchParams(location.search);
    const game = params.get('game');
    const profiles = ${JSON.stringify(profiles)};
    const builtins = ${JSON.stringify(builtins)};
    const dataset = ${root};
    dataset.game = Object.hasOwn(profiles, game) ? game : 'cs2';
    const requested = params.get('event');
    const profile = Object.hasOwn(builtins[dataset.game] || {}, requested) ?
      builtins[dataset.game][requested] : profiles[dataset.game];
    if (profile) {
      window.oneshotEvent = Object.freeze(profile);
      dataset.event = profile.slug;
      dataset.kind = profile.kind;
    }
  }\n`;
}
