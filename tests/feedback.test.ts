import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DETENT_ML, pourFeedback, withinEarshot } from '../src/audio/feedback.ts';
import { LevelInput } from '../src/input/input.ts';
import { LOCK, levelOf } from '../src/sim/bits.ts';

test('on a shared device no sound or buzz follows the amount, whatever the cup does', () => {
  for (let before = 0; before <= 300; before += 7) {
    for (let after = 0; after <= 300; after += 11) {
      assert.deepEqual(pourFeedback(true, before, after), { flow: 0, detent: false });
    }
  }
});

test('only a match against a bot is out of earshot: pass and play and online are both quiet', () => {
  assert.equal(withinEarshot('pass'), true);
  assert.equal(withinEarshot('online'), true);
  assert.equal(withinEarshot('bot'), false);
});

test('on a private device filling, pouring back and detents are all heard', () => {
  assert.ok(pourFeedback(false, 10, 12).flow > 0);
  assert.ok(pourFeedback(false, 12, 10).flow < 0);
  assert.equal(pourFeedback(false, DETENT_ML - 1, DETENT_ML).detent, true);
  assert.equal(pourFeedback(false, 1, 2).detent, false);
  assert.deepEqual(pourFeedback(false, 50, 50), { flow: 0, detent: false });
});

test('the input makes no mask outside a turn, and a set-down lasts one tick', () => {
  const input = new LevelInput();
  input.pressLock();
  assert.equal(input.tick(), 0);
  input.begin(300, 300);
  input.pressLock();
  const mask = input.tick();
  assert.equal(mask & LOCK, LOCK);
  assert.equal(levelOf(mask), 0);
  assert.equal(input.tick() & LOCK, 0);
  input.end();
  assert.equal(input.tick(), 0);
});
