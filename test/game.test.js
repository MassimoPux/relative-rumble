const { test } = require('node:test');
const assert = require('node:assert');
const G = require('../public/js/game.js');

const Q = (id) => ({ id, question: id, answers: [40, 30, 20, 10].map((points, i) => ({ text: 'a' + i, points })) });
function start(rounds = 1) {
  const s = G.freshState();
  G.setup(s, { name: 'A', players: ['a1', 'a2', 'a3'] }, { name: 'B', players: ['b1', 'b2'] }, rounds);
  G.intro(s, Q('q1'));
  G.ask(s, 1000);
  return s;
}
const scores = (s) => s.teams.map((t) => t.score);

test('round values', () => {
  const all = (n) => Array.from({ length: n }, (_, i) => G.multiplier(i + 1, n));
  assert.deepEqual([all(1), all(2), all(3), all(5)], [[1], [1, 2], [1, 2, 3], [1, 1, 1, 2, 3]]);
});

test('the top answer wins the face-off at once', () => {
  const s = start();
  assert.equal(G.hit(s, 0), false); // nobody has buzzed
  G.buzzed(s, 't2');
  G.hit(s, 0);
  assert.equal(s.phase, 'choice');
  assert.equal(s.fo.winner, 't2');
});

test('a better answer takes the face-off, a worse one or a miss does not', () => {
  for (const [first, second, winner] of [[2, 1, 't2'], [1, 2, 't1'], [1, null, 't1'], [null, 3, 't2']]) {
    const s = start();
    G.buzzed(s, 't1');
    for (const i of [first, second]) { assert.equal(s.phase, 'faceoff'); if (i === null) G.miss(s); else G.hit(s, i); }
    assert.equal(s.fo.winner, winner);
  }
});

test('two misses bring up the next players', () => {
  const s = start();
  G.buzzed(s, 't1');
  G.miss(s); G.miss(s);
  assert.equal(s.phase, 'faceoff');
  assert.equal(G.faceoffTurn(s), 't1');
  assert.equal(G.faceoffPlayer(s, 't1'), 'a2');
  G.hit(s, 0);
  G.choose(s, true);
  assert.equal(G.speakerName(s), 'a3');
});

test('clearing the board wins the bank', () => {
  const s = start();
  G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, true);
  assert.equal(G.speakerName(s), 'a2');
  G.hit(s, 1); G.miss(s); G.hit(s, 2);
  assert.equal(G.hit(s, 2), false); // already showing
  G.hit(s, 3);
  assert.equal(s.phase, 'result');
  assert.deepEqual(scores(s), [100, 0]);
});

test('three strikes, then steal or not', () => {
  for (const steal of [true, false]) {
    const s = start();
    G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, false); // passed: B plays
    assert.equal(s.control, 't2');
    G.miss(s); G.miss(s); assert.equal(s.phase, 'play');
    G.miss(s); assert.equal(s.phase, 'steal');
    if (steal) G.hit(s, 1); else G.miss(s);
    assert.deepEqual(scores(s), steal ? [70, 0] : [0, 40]);
    assert.equal(s.result.stole, steal);
    G.revealNext(s);
    assert.equal(s.open[3], true); // lowest first, for no points
    assert.deepEqual(scores(s), steal ? [70, 0] : [0, 40]);
  }
});

test('later rounds multiply, move the face-off on, and a tie can be broken', () => {
  const s = start(2);
  G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, true); G.miss(s); G.miss(s); G.miss(s); G.miss(s);
  assert.equal(G.finish(s), false);
  G.intro(s, Q('q2'));
  assert.equal(G.faceoffPlayer(s, 't1'), 'a2');
  G.ask(s, 2000); G.buzzed(s, 't2'); G.miss(s); G.hit(s, 2); G.choose(s, false); G.miss(s); G.miss(s); G.miss(s); G.miss(s);
  assert.deepEqual(scores(s), [40, 40]); // 20 points, doubled
  G.finish(s);
  assert.equal(G.leaders(s).length, 2);
  G.tiebreak(s, Q('q3'));
  assert.deepEqual([s.phase, s.round, s.rounds], ['intro', 3, 3]);
});

test('reopened buzzers ignore the old buzz', () => {
  const s = start();
  const key = G.buzzKey(s);
  G.buzzed(s, 't1');
  assert.equal(G.buzzKey(s), null);
  G.reopenBuzzers(s, 5000);
  assert.notEqual(G.buzzKey(s), key);
});

test('a swapped question can come up again later', () => {
  const s = G.freshState();
  G.setup(s, { name: 'A', players: ['a'] }, { name: 'B', players: ['b'] }, 3);
  G.intro(s, Q('q1'));
  G.setQuestion(s, Q('q2'));
  assert.deepEqual(s.asked, ['q2']);
});

// a finished game that A won
function won() {
  const s = start();
  G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, true); G.hit(s, 1); G.hit(s, 2); G.hit(s, 3);
  G.finish(s);
  G.fmStart(s, [1, 2, 3, 4, 5].map((i) => Q('f' + i)));
  return s;
}

test('Fast Money: both players, passes, repeats and the total', () => {
  const s = won();
  assert.equal(G.fmPlayer(s, 0), 'a1');
  G.fmPick(s, 0, 1); // picking the second player swaps them
  assert.deepEqual(s.fm.who, [1, 0]);
  G.fmGo(s, 1000);
  assert.equal(s.fm.endsAt, 21000);
  G.fmAnswer(s, 0); G.fmAnswer(s, null); G.fmAnswer(s, 0); G.fmAnswer(s, 0); G.fmAnswer(s, -1);
  assert.deepEqual([s.phase, s.fm.at], ['fmPlay', 1]); // back to the one they passed
  G.fmAnswer(s, null);
  assert.equal(s.fm.at, 1);
  G.fmAnswer(s, 0);
  assert.equal(s.phase, 'fmReview');
  assert.equal(G.fmTotal(s), 0); // nothing revealed yet
  assert.equal(G.fmNext(s), false);
  G.fmReveal(s);
  assert.equal(G.fmFix(s, 0, 1), false); // already revealed
  G.fmFix(s, 4, 3);
  for (let i = 0; i < 4; i++) G.fmReveal(s);
  assert.equal(G.fmReveal(s), false);
  assert.equal(G.fmTotal(s), 170);
  G.fmNext(s);
  assert.equal(G.fmPick(s, 1, 1), false); // the first player can't go again
  G.fmGo(s, 50000);
  assert.equal(s.fm.endsAt, 75000);
  assert.equal(G.fmAnswer(s, 0), false); // a repeat
  G.fmAnswer(s, 1);
  G.fmTime(s);
  assert.equal(G.fmResult(s, 1, 2).text, 'No answer');
  for (let i = 0; i < 5; i++) G.fmReveal(s);
  G.fmNext(s);
  assert.deepEqual([s.phase, G.fmTotal(s)], ['fmEnd', 200]);
});

test('Fast Money needs a winner and five questions', () => {
  const s = won();
  const again = { ...s, phase: 'final' };
  assert.equal(G.fmStart(again, [Q('x')]), false);
  again.teams = s.teams.map((t) => ({ ...t, score: 5 }));
  assert.equal(G.fmStart(again, [1, 2, 3, 4, 5].map((i) => Q('g' + i))), false);
});
