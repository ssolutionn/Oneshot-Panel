import {validateVeto} from '../../core.js';

export function mapsFromVeto(veto) {
  if (veto?.format !== 'BO3' || veto.actions.length !== 6) return null;
  const [decider] = validateVeto(veto.actions, veto.format, veto.first);
  return [...veto.actions.filter(a => a.type === 'pick').map(a => ({name:a.map, pick:a.team})),
    {name:decider, pick:null}];
}

export function result(maps, scores, live) {
  const wins = [0,0];
  let next = 0;
  const updated = maps.map(({name,pick}, i) => {
    const pair = scores[i];
    if (pair.every(v => v === '')) return {name,pick};
    if (pair.some(v => !/^\d{1,3}$/.test(v)) || +pair[0] === +pair[1])
      throw Error('Укажи два разных целых счёта для ' + name);
    if (next !== i || wins.includes(2)) throw Error('Проверь порядок карт и окончание серии.');
    next++;
    wins[+pair[0] > +pair[1] ? 0 : 1]++;
    return {name,pick,score:pair.map(Number)};
  });
  if (!wins.includes(2) && live && updated[next]) updated[next].live = true;
  return updated;
}
