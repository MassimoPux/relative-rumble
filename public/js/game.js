// Game rules shared by the host page, the TV page, the server and the tests.
// Each move changes the state it is given; it returns false when the move isn't allowed.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Game = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const COLORS = ['#b8352a', '#235a86'];
  const MAX_STRIKES = 3;

  function freshState() {
    return {
      gameId: Math.random().toString(36).slice(2, 10),
      version: 1,
      at: 0, // server time of the last change; the newest game wins when a phone reconnects
      phase: 'lobby', // lobby, teams, intro, faceoff, choice, play, steal, result, final
      teams: [], // { id, name, color, players, score, up }; `up` = whose turn it is for the face-off
      round: 0,
      rounds: 3,
      q: null, // { id, question, answers: [{ text, points }] }, best answer first
      asked: [],
      open: [], // which answers are showing
      bank: 0,
      strikes: 0,
      control: null, // team playing the board
      speaker: 0, // counts turns while a team plays the board
      fo: null, // face-off: { first, openAt, tries: [{ teamId, idx }], winner }
      tvMode: 'auto', // 'auto', 'high' or 'low' (no movement or shadows, for old smart TVs)
      result: null, // { teamId, pts, stole }
    };
  }

  const other = (s, id) => s.teams.filter((t) => t.id !== id)[0].id;
  const team = (s, id) => s.teams.filter((t) => t.id === id)[0] || null;
  const at = (list, i) => list[i % list.length];

  // The last round is worth triple and the one before it double.
  function multiplier(round, rounds) {
    return Math.max(1, Math.min(3, rounds) - Math.max(0, rounds - round));
  }

  function setup(s, a, b, rounds) {
    const make = (t, i) => ({ id: 't' + (i + 1), name: t.name, color: COLORS[i], players: t.players.slice(), score: 0, up: 0 });
    s.teams = [a, b].map(make);
    s.rounds = rounds;
    s.round = 0;
    s.asked = [];
    s.phase = 'teams';
  }

  function intro(s, q) {
    if (['teams', 'result', 'final'].indexOf(s.phase) < 0 || !q) return false;
    if (s.round) s.teams.forEach((t) => { t.up++; });
    s.round++;
    s.phase = 'intro';
    setQuestion(s, q);
  }
  function setQuestion(s, q) {
    if (s.phase !== 'intro') return false;
    // a question swapped out before anyone saw it goes back in the pile
    if (s.asked.length === s.round) s.asked.pop();
    s.q = { id: q.id, question: q.question, answers: q.answers };
    s.asked.push(q.id);
    s.open = q.answers.map(() => false);
    s.bank = 0;
    s.strikes = 0;
    s.control = null;
    s.speaker = 0;
    s.result = null;
    s.fo = { first: null, openAt: 0, tries: [], winner: null };
  }

  // who plays the face-off for a team; further down the line when nobody gets one right
  function faceoffPlayer(s, id) {
    const t = team(s, id);
    return at(t.players, t.up + (s.fo ? Math.floor(s.fo.tries.length / 2) : 0));
  }
  function setFaceoffPlayer(s, id, idx) {
    if (s.phase !== 'intro' || team(s, id).players[idx] === undefined) return false;
    team(s, id).up = idx;
  }

  function ask(s, now) {
    if (s.phase !== 'intro') return false;
    s.phase = 'faceoff';
    s.fo.openAt = now;
  }
  function buzzed(s, id) {
    if (s.phase !== 'faceoff' || s.fo.first || !team(s, id)) return false;
    s.fo.first = id;
  }
  function reopenBuzzers(s, now) {
    if (s.phase !== 'faceoff' || !s.fo.first || s.fo.tries.length) return false;
    s.fo.first = null;
    s.fo.openAt = now;
  }
  // the team whose turn it is to answer in the face-off
  function faceoffTurn(s) {
    if (s.phase !== 'faceoff' || !s.fo.first) return null;
    return s.fo.tries.length % 2 ? other(s, s.fo.first) : s.fo.first;
  }

  function show(s, idx) {
    if (!s.q.answers[idx] || s.open[idx]) return false;
    s.open[idx] = true;
  }
  function score(s, idx) {
    if (show(s, idx) === false) return false;
    s.bank += s.q.answers[idx].points;
  }

  function faceoffWinner(s, id) {
    s.fo.winner = id;
    s.phase = 'choice';
  }

  // the host tapped an answer
  function hit(s, idx) {
    if (['faceoff', 'play', 'steal'].indexOf(s.phase) < 0) return false;
    const turn = faceoffTurn(s);
    if (s.phase === 'faceoff' && !turn) return false;
    if (score(s, idx) === false) return false;
    if (s.phase === 'faceoff') faceoffTry(s, turn, idx);
    else if (s.phase === 'steal') award(s, other(s, s.control), true);
    else {
      s.speaker++;
      if (s.open.every(Boolean)) award(s, s.control, false);
    }
  }
  // the host tapped the X
  function miss(s) {
    if (s.phase === 'faceoff') {
      const turn = faceoffTurn(s);
      if (!turn) return false;
      faceoffTry(s, turn, null);
    } else if (s.phase === 'play') {
      s.strikes++;
      s.speaker++;
      if (s.strikes >= MAX_STRIKES) s.phase = 'steal';
    } else if (s.phase === 'steal') award(s, s.control, false);
    else return false;
  }

  function faceoffTry(s, id, idx) {
    const tries = s.fo.tries;
    tries.push({ teamId: id, idx: idx });
    if (idx === 0) return faceoffWinner(s, id); // nothing beats the top answer
    if (tries.length % 2) return undefined; // the other team gets a go
    const pair = tries.slice(-2).filter((t) => t.idx !== null).sort((a, b) => a.idx - b.idx);
    if (pair.length) faceoffWinner(s, pair[0].teamId);
    return undefined; // two misses: the next pair of players answer
  }

  function choose(s, play) {
    if (s.phase !== 'choice') return false;
    s.control = play ? s.fo.winner : other(s, s.fo.winner);
    // the face-off players have had their go, so the next one along starts
    s.speaker = Math.floor((s.fo.tries.length - 1) / 2) + 1;
    s.phase = 'play';
    if (s.open.every(Boolean)) award(s, s.control, false);
  }
  function speakerName(s) {
    const t = team(s, s.control);
    return t ? at(t.players, t.up + s.speaker) : '';
  }

  function award(s, id, stole) {
    const pts = s.bank * multiplier(s.round, s.rounds);
    team(s, id).score += pts;
    s.result = { teamId: id, pts: pts, stole: stole };
    s.phase = 'result';
  }
  // after the round: turn over what nobody guessed, lowest first, for no points
  function revealNext(s) {
    if (s.phase !== 'result') return false;
    return show(s, s.open.lastIndexOf(false));
  }

  function leaders(s) {
    const best = Math.max.apply(null, s.teams.map((t) => t.score));
    return s.teams.filter((t) => t.score === best);
  }
  function finish(s) {
    if (s.phase !== 'result' || s.round < s.rounds) return false;
    s.phase = 'final';
  }
  function tiebreak(s, q) {
    if (s.phase !== 'final' || leaders(s).length < 2 || !q) return false;
    s.rounds++;
    return intro(s, q);
  }

  // Buzzes belong to one opening of the buzzers in one round of one game.
  function buzzKey(s) {
    if (!s || s.phase !== 'faceoff' || !s.fo || s.fo.first) return null;
    return [s.gameId, s.round, s.fo.openAt].join('|');
  }

  return {
    COLORS, MAX_STRIKES, freshState, other, team, multiplier, setup, intro, setQuestion, faceoffPlayer, setFaceoffPlayer, ask, buzzed,
    reopenBuzzers, faceoffTurn, hit, miss, choose, speakerName, revealNext, leaders, finish, tiebreak, buzzKey,
  };
});
