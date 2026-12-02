import { fetchShortDocument } from './veto-short-links.js';
import { shortTokenValid } from './veto-short-protocol.js';

const slug = 'vdo_player';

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

export async function resolvePlayerLink(origin, token) {
  if (!shortTokenValid(token)) throw new Error('Ссылка неполная.');
  const data = await fetchShortDocument(origin, slug, token);
  if (data?.v !== 1) throw new Error('Ссылка недоступна.');
  return playerDestination(data.destination);
}
