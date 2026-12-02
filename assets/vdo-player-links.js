import { fetchShortDocument, storeShortDocument } from './veto-short-links.js';
import { shortTokenValid } from './veto-short-protocol.js';

const slug = 'vdo_player';
const pending = new Map();
const known = new Map();

export function playerDestination(value) {
  const url = new URL(value);
  if (url.origin !== 'https://vdo.ninja' || url.pathname !== '/' ||
      url.username || url.password || url.hash || !url.searchParams.get('push') ||
      !url.searchParams.get('room') ||
      [...url.searchParams.keys()].some(key => !['room','password','broadcast','do','mute','mutespeaker','push'].includes(key))) {
    throw new Error('Некорректная ссылка игрока.');
  }
  return url.href;
}

export function preparePlayerLink(full) {
  if (known.has(full)) return Promise.resolve(known.get(full));
  if (!pending.has(full)) pending.set(full, shorten(full).catch(() => full).finally(() => pending.delete(full)));
  return pending.get(full);
}

async function shorten(full) {
  const destination = playerDestination(full);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(destination)));
  const key = 'oneshot-vdo:' + Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  let token;
  try { token = localStorage.getItem(key); } catch { /* Optional cache. */ }
  if (!shortTokenValid(token)) {
    token = await storeShortDocument(location.origin, slug, { v: 1, destination });
    try { localStorage.setItem(key,token); } catch { /* Optional cache. */ }
  }
  const link = new URL('/v', location.origin);
  link.hash = token;
  known.set(full, link.href);
  return link.href;
}

export async function resolvePlayerLink(origin, token) {
  if (!shortTokenValid(token)) throw new Error('Ссылка неполная.');
  const data = await fetchShortDocument(origin, slug, token);
  if (data?.v !== 1) throw new Error('Ссылка недоступна.');
  return playerDestination(data.destination);
}
