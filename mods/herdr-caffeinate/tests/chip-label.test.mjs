// Quoterm fork: the status-bar chip's value (views/describe.js `chipLabel`): nothing while off or starting, the mode
// word while awake or waiting, and a running timer's time left in the short status-bar form ("41m", "1h 5m").
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setLanguage} from '../mods/herdr-caffeinate/core/i18n.js';
import {chipLabel, shortMinutesLabel} from '../mods/herdr-caffeinate/views/describe.js';

const NOW = 1_800_000_000_000;
const look = (over) => ({phase: 'active', mode: 'on', reason: 'user', active: true, endsAt: null, ...over});

test('shortMinutesLabel writes minutes, hours, and both, in each language', () => {
  setLanguage('en');
  assert.equal(shortMinutesLabel(1), '1m');
  assert.equal(shortMinutesLabel(59), '59m');
  assert.equal(shortMinutesLabel(60), '1h');
  assert.equal(shortMinutesLabel(65), '1h 5m');
  assert.equal(shortMinutesLabel(1440), '24h');
  setLanguage('ko');
  assert.equal(shortMinutesLabel(45), '45분');
  assert.equal(shortMinutesLabel(125), '2시간 5분');
  setLanguage('en');
});

test('chipLabel shows no value while off or starting', () => {
  setLanguage('en');
  assert.equal(chipLabel(look({phase: 'off', mode: 'off', active: false}), NOW), null);
  assert.equal(chipLabel(look({phase: 'starting', mode: null, active: false}), NOW), null);
});

test('chipLabel shows the mode while awake or waiting', () => {
  setLanguage('en');
  assert.equal(chipLabel(look({mode: 'on'}), NOW), 'On');
  assert.equal(chipLabel(look({mode: 'agent'}), NOW), 'Agent');
  assert.equal(chipLabel(look({phase: 'waiting', mode: 'agent', active: false}), NOW), 'Agent');
});

test('chipLabel shows a timer as the short time left, rounded up', () => {
  setLanguage('en');
  assert.equal(chipLabel(look({mode: 'timer', endsAt: NOW + 41 * 60_000 - 30_000}), NOW), '41m');
  assert.equal(chipLabel(look({mode: 'timer', endsAt: NOW + 65 * 60_000}), NOW), '1h 5m');
  assert.equal(chipLabel(look({mode: 'timer', endsAt: null}), NOW), 'Timer');
});
