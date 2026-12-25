const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../public/js/game.js');
const { Buzzers } = require('../lib/buzzers');

function setup() {
  let clock = 10000;
  const b = new Buzzers({ onChange() {}, now: () => clock });
  const s = G.freshState();
  G.setup(s, { name: 'A', players: ['Ana', 'Al'] }, { name: 'B', players: ['Bo', 'Bea'] }, 1);
  G.intro(s, { id: 'SECRETQ', question: 'SECRETQ', answers: [{ text: 'SECRETA', points: 9 }, { text: 'x', points: 1 }] });
  G.ask(s, 9000);
  b.setState(s);
  for (const [pid, teamId, player] of [['p1', 't1', 'Ana'], ['p2', 't2', 'Bo'], ['p3', 't1', 'Al']]) { b.connect(pid, pid); assert.equal(b.join(pid, pid, { teamId, player }), null); }
  return { b, s, key: G.buzzKey(s), tick: (n) => { clock += n; } };
}

test('the earlier press wins even when it arrives second', () => {
  const { b, key } = setup();
  b.press('p1', { key, at: 9900 });
  b.press('p2', { key, at: 9800 });
  assert.deepEqual(b.forScreens().list, []);
  b.settle();
  assert.equal(b.forScreens().list[0].teamId, 't2');
  assert.equal(b.forPlayer('p1').answering, 't2');
});

test('only the face-off players, on the open question, can buzz', () => {
  const { b, key } = setup();
  b.press('p3', { key, at: 9500 }); // not up
  b.press('p1', { key: 'old', at: 9500 });
  b.press('p1', { key, at: 8000 }); // before the question
  assert.equal(b.waiting, null);
});

test('one phone per player, unless that phone has gone', () => {
  const { b } = setup();
  assert.equal(b.join('p9', 'p9', { teamId: 't1', player: 'Ana' }), 'taken');
  assert.equal(b.join('p9', 'p9', { teamId: 't1', player: 'Zed' }), 'gone');
  b.disconnect('p1', 'p1');
  assert.equal(b.join('p9', 'p9', { teamId: 't1', player: 'Ana', auto: true }), 'taken');
  assert.equal(b.join('p9', 'p9', { teamId: 't1', player: 'Ana' }), null);
  b.remove('t1', 'Ana');
  assert.equal(b.forPlayer('p9').you, null);
  assert.equal(b.join('p9', 'p9', { teamId: 't1', player: 'Ana', auto: true }), 'removed');
});

test('phones never get the question or answers', () => {
  const { b } = setup();
  assert.doesNotMatch(JSON.stringify(b.forPlayer('p1')), /SECRET/);
});
