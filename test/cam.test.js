import test from 'node:test';
import assert from 'node:assert/strict';
import {camTarget, playerLine, playerText, pushUrl} from '../core.js';

test('OneShot camera messages preserve the exact VDO push target', () => {
  const origin = 'https://panel.example';
  for (const password of ['', 'п&?#%']) {
    const p = {nick:'Ace', room:'mlbb тест', id:'Ace_123', password};
    const line = playerLine(p, origin);
    assert.ok(playerText({name:'Team'}, [p], origin).endsWith(line));
    assert.match(line, /^\*\*Ace\*\* https:\/\/panel\.example\/cam#[\w-]+$/);
    assert.equal(camTarget(new URL(line.split(' ')[1]).hash), pushUrl(p));
    assert.equal(playerLine(p), '**Ace** ' + pushUrl(p));
  }
});
test('invalid camera fragments cannot redirect', () => {
  for (const hash of ['', '#!', '#x', '#' + btoa('["https://example.org"]')]) assert.equal(camTarget(hash), null);
});
test('compact S3 and custom camera links keep capture options', () => {
  const p = {room:'mlbb_'+'a'.repeat(14),id:'mlbb_'+'b'.repeat(24),password:'c'.repeat(20),cameraOnly:true};
  for (const player of [p,{...p,id:'new_id',lanOnly:true},{...p,rowRoom:true}]) {
    const url = new URL(playerLine(player,'https://example.org').split(' ')[1]);
    if (player === p) assert.equal(url.hash.length,41);
    assert.equal(camTarget(url.hash),pushUrl(player));
  }
});
