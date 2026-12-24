import test from 'node:test';
import assert from 'node:assert/strict';
import {camTarget, connectMlbbCameras, playerLine, playerText, pushUrl, viewUrl, vdoPushId} from '../core.js';

test('CC3 gives players compact direct VDO links matching OBS', async () => {
  const teams = ['Team WW','LUNTIKI','Nemesis','Y27'].map(name => ({name,players:[{nick:'Ace',key:name+':ace'}]}));
  await connectMlbbCameras(teams,'ab'.repeat(32),{cc3:true});
  assert.deepEqual(teams.map(t=>t.room),['CC3_WW','CC3_LUNTIKI','CC3_NEMESIS','CC3_Y27']);
  for (const t of teams) {
    const p = t.players[0], link = pushUrl(p), q = new URL(link).searchParams, obs = new URL(viewUrl(p)).searchParams;
    assert.match(link,/^https:\/\/vdo\.ninja\/\?r=CC3_\w+&id=Ace_\w{5}&p=[\w-]{14}&bc&do&m&sm&wc&ado=0$/);
    assert.equal(q.get('r'),obs.get('room'));
    assert.equal(q.get('p'),obs.get('password'));
    assert.equal(vdoPushId(link),obs.get('view'));
    assert.ok(playerLine(p).endsWith(link));
    assert.ok(playerText(t,t.players).endsWith(link));
  }
});
test('legacy links still resolve only to VDO', () => {
  assert.equal(camTarget('#C'+'A'.repeat(39)),pushUrl({room:'mlbb_'+'0'.repeat(14),id:'mlbb_'+'0'.repeat(24),password:'0'.repeat(20),cameraOnly:true}));
  assert.equal(camTarget('#!'),null);
});
