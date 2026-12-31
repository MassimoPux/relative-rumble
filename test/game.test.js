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

test('round values, with Fast Money as the last round', () => {
  const all = (rounds, fast) => Array.from({ length: rounds }, (_, i) => G.multiplier({ phase: 'play', round: i + 1, rounds, fast }));
  assert.deepEqual([all(1), all(2), all(3), all(5)], [[1], [1, 2], [1, 2, 3], [1, 1, 1, 2, 3]]);
  assert.deepEqual([all(1, true), all(3, true)], [[1], [1, 1, 2]]);
  assert.equal(G.multiplier({ phase: 'fmPlay', round: 3, rounds: 3, fast: true }), 3);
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

const five = () => [1, 2, 3, 4, 5].map((i) => Q('f' + i));
// A is 100 ahead after the only round, and Fast Money (worth double here) comes next
function fastGame() {
  const s = start();
  s.fast = true;
  G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, true); G.hit(s, 1); G.hit(s, 2); G.hit(s, 3);
  G.fmStart(s, five());
  return s;
}
const say = (s, list) => list.forEach((i) => G.fmAnswer(s, i));
const reveal = (s) => { for (let i = 0; i < 5; i++) G.fmReveal(s); };

test('Fast Money decides the game between one player from each team', () => {
  const s = fastGame();
  assert.deepEqual(s.fm.teams, ['t2', 't1']); // the team behind goes first
  assert.equal(G.fmPick(s, 0, 2), false); // B only has two players
  G.fmPick(s, 0, 0);
  assert.equal(G.fmPlayer(s, 0), 'b1');
  G.fmGo(s, 1000);
  assert.equal(s.fm.endsAt, 31000);
  say(s, [0, null, 0, 0, -1]);
  assert.deepEqual([s.phase, s.fm.at], ['fmPlay', 1]); // back to the one they passed
  assert.equal(G.fmFix(s, 0, 0, 1), false); // not while the clock is running
  say(s, [0]);
  assert.equal(s.phase, 'fmReview');
  assert.equal(G.fmNext(s), false);
  assert.equal(G.standing(s, 't2'), 0); // nothing revealed yet
  reveal(s);
  assert.equal(G.standing(s, 't2'), 320);
  G.fmNext(s);
  assert.equal(G.fmPick(s, 0, 1), false); // they have already played
  G.fmGo(s, 50000);
  assert.equal(s.fm.endsAt, 80000);
  say(s, [0, 1]); // the same answer as the other player is fine
  G.fmTime(s);
  assert.equal(G.fmResult(s, 1, 2).text, 'No answer');
  reveal(s);
  G.fmNext(s);
  assert.equal(s.phase, 'final');
  assert.deepEqual(scores(s), [240, 320]);
  assert.equal(G.leaders(s)[0].id, 't2');
});

test('the host can edit answers after the clock, after the reveal and after the end', () => {
  const s = fastGame();
  G.fmGo(s, 0); say(s, [0]); G.fmTime(s);
  G.fmFix(s, 0, 1, 2);
  G.fmReveal(s); G.fmReveal(s);
  assert.equal(G.standing(s, 't2'), 120);
  G.fmFix(s, 0, 1, -1, 'a wild guess'); // already revealed
  assert.deepEqual(G.fmResult(s, 0, 1), { text: 'a wild guess', points: 0 });
  assert.equal(G.standing(s, 't2'), 80);
  reveal(s); G.fmNext(s);
  G.fmFix(s, 0, 1, 0); // between the players
  assert.equal(G.standing(s, 't2'), 160);
  assert.equal(G.fmFix(s, 1, 0, 0), false); // hasn't played yet
  G.fmGo(s, 0); G.fmTime(s); reveal(s); G.fmNext(s);
  assert.deepEqual(scores(s), [100, 160]);
  G.fmFix(s, 0, 1, null);
  G.fmFix(s, 1, 0, 3);
  assert.deepEqual(scores(s), [120, 80]); // the winner changes too
});

test('a tie after Fast Money goes to a normal deciding round', () => {
  const s = fastGame();
  G.fmGo(s, 0); say(s, [0, 3, -1, -1, -1]); reveal(s); G.fmNext(s);
  G.fmGo(s, 0); G.fmTime(s); reveal(s); G.fmNext(s);
  assert.deepEqual(scores(s), [100, 100]);
  G.tiebreak(s, Q('q9'));
  assert.deepEqual([s.phase, s.fm, G.multiplier(s)], ['intro', null, 2]);
});

test('Fast Money only follows the last round, with five questions', () => {
  const s = start(2);
  s.fast = true;
  assert.equal(G.fmStart(s, five()), false);
  G.buzzed(s, 't1'); G.hit(s, 0); G.choose(s, true); G.hit(s, 1); G.hit(s, 2); G.hit(s, 3);
  assert.equal(G.fmStart(s, five()), false); // one round to go
  assert.equal(G.fmStart({ ...s, round: 2 }, [Q('x')]), false);
});

test('changing the look recolours the teams', () => {
  const s = start();
  assert.deepEqual(s.teams.map((t) => t.color), G.THEMES.spot);
  G.setTheme(s, 'lunch');
  assert.deepEqual(s.teams.map((t) => t.color), G.THEMES.lunch);
  delete s.theme; // a game saved before looks existed
  assert.equal(G.upgrade(s).theme, 'spot');
});
