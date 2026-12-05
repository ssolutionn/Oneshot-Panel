import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_TOURNAMENTS, tournamentProfile, tournamentUrl, tournamentAssets, driveFolderId, sheetTab } from '../assets/tournament-profiles.js';
import { playerDestination } from '../assets/vdo-player-links.js';

test('a tournament URL carries its Sheets tabs and Drive folder across browsers', () => {
  const id = 'a'.repeat(44), drive = 'b'.repeat(33);
  const profile = { id, drive, gid:'0', name:'Зимний турнир', game:'dota2',
    scheduleGid:'102', playoffsGid:'103', assetsGid:'104', blocks:false };
  const url = tournamentUrl(profile.game, profile, 'https://panel.example');
  assert.deepEqual(tournamentProfile('dota2', url.search), profile);
  assert.equal(tournamentProfile('unknown', url.search), null);
  assert.deepEqual(sheetTab(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), { id, gid:'0' });
  assert.equal(sheetTab(`https://docs.google.com.example/spreadsheets/d/${id}/edit#gid=0`), null);
  assert.equal(driveFolderId(`https://drive.google.com/drive/u/0/folders/${drive}`), drive);
});

test('built-in Labor Reserves events stay in their game menus', () => {
  for (const game of ['dota2', 'cs2']) {
    const slug = `trudovye-rezervy-${game}`;
    const event = BUILTIN_TOURNAMENTS[game].find(row => row.slug === slug);
    assert.ok(event);
    assert.equal(tournamentUrl(game, event, 'https://panel.example').href,
      `https://panel.example/?game=${game}&event=${slug}`);
    assert.equal(tournamentProfile(game, `?game=${game}&event=${slug}`), null);
  }
});

test('materials accept Drive file URLs and separate portraits from team logos', () => {
  const id = 'c'.repeat(33), drive = `https://drive.google.com/file/d/${id}/view`;
  const { logos, portraits } = tournamentAssets([
    ['Team A', '', drive], ['Team A', 'Player A', drive],
    ['Team B', '', `https://example.com/file/d/${id}/view`]
  ]);
  assert.deepEqual(Object.values(logos), [`https://lh3.googleusercontent.com/d/${id}`]);
  assert.deepEqual(Object.values(portraits), [id]);
});

test('short camera links resolve only to VDO.Ninja player invitations', () => {
  const full = 'https://vdo.ninja/?room=qa&password=test&broadcast&do&mute&mutespeaker&push=qa01';
  assert.equal(playerDestination(full), full);
  for (const bad of [full.replace('vdo.ninja','vdo.ninja.example'), full.replace('/?','/other?'),
    full + '#fragment', full + '&view=other']) {
    assert.throws(() => playerDestination(bad), /Некорректная ссылка игрока/);
  }
});
