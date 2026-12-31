// Game rules shared by the host page, the TV page, the server and the tests.
// Each move changes the state it is given; it returns false when the move isn't allowed.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Game = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // the two looks, with their team colours
  const THEMES = { spot: ['#d02c50', '#0b8070'], lunch: ['#b8352a', '#235a86'] };
  const MAX_STRIKES = 3;

  function freshState() {
    return {
      gameId: Math.random().toString(36).slice(2, 10),
      version: 1,
      at: 0, // server time of the last change; the newest game wins when a phone reconnects
      phase: 'lobby', // lobby, teams, intro, faceoff, choice, play, steal, result,
      // then Fast Money: fmReady, fmPlay, fmReview; then final
      teams: [], // { id, name, color, players, score, up }; `up` = whose turn it is for the face-off
      round: 0,
      rounds: 3, // not counting Fast Money
      fast: false, // whether Fast Money comes after the last round
      q: null, // { id, question, answers: [{ text, points }] }, best answer first
      asked: [],
      open: [], // which answers are showing
      bank: 0,
      strikes: 0,
      control: null, // team playing the board
      speaker: 0, // counts turns while a team plays the board
      fo: null, // face-off: { first, openAt, tries: [{ teamId, idx }], winner }
      theme: 'spot', // 'spot' (Spotlight) or 'lunch' (The Long Lunch)
      tvMode: 'auto', // 'auto', 'high' or 'low' (no movement or shadows, for old smart TVs)
      fm: null, // Fast Money, see fmStart
      result: null, // { teamId, pts, stole }
    };
  }

  function setTheme(s, theme) {
    s.theme = THEMES[theme] ? theme : 'spot';
    s.teams.forEach((t, i) => { t.color = THEMES[s.theme][i]; });
  }

  const other = (s, id) => s.teams.filter((t) => t.id !== id)[0].id;
  const team = (s, id) => s.teams.filter((t) => t.id === id)[0] || null;
  const at = (list, i) => list[i % list.length];

  // The last round of the game is worth triple and the one before it double.
  // Fast Money counts as a round, so it is usually the triple one.
  function multiplier(s) {
    const total = s.rounds + (s.fast ? 1 : 0), round = s.phase.indexOf('fm') === 0 ? total : s.round;
    return Math.max(1, Math.min(3, total) - Math.max(0, total - round));
  }

  function setup(s, a, b, rounds, fast) {
    const make = (t, i) => ({ id: 't' + (i + 1), name: t.name, color: THEMES[s.theme][i], players: t.players.slice(), score: 0, up: 0 });
    s.teams = [a, b].map(make);
    s.rounds = rounds;
    s.fast = !!fast;
    s.fm = null;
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
    const pts = s.bank * multiplier(s);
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
    s.fast = false; // this round decides it
    s.fm = null;
    return intro(s, q);
  }

  // ---- Fast Money ----
  // The deciding round. One player from each team answers the same five questions against
  // the clock, the team that is behind first. Their points are multiplied and added to
  // the team's score. Both players may give the same answer, so going second is fair.
  const FM = { questions: 5, seconds: 30 };

  function fmStart(s, qs) {
    if (s.phase !== 'result' || s.round < s.rounds || !s.fast || qs.length !== FM.questions) return false;
    const blank = () => qs.map(() => null);
    const order = s.teams.slice().sort((a, b) => a.score - b.score);
    s.fm = {
      teams: order.map((t) => t.id), // who goes first and second
      who: order.map((t) => (t.up + 1) % t.players.length), // which player from each
      qs: qs.map((q) => ({ id: q.id, question: q.question, answers: q.answers })),
      turn: 0,
      given: [blank(), blank()], // per player: null = nothing said, else { idx, text }; idx -1 = not on the board
      at: 0, // question being asked
      seen: 0, // how many questions have been read out this turn
      endsAt: 0,
      shown: [0, 0], // how many answers have been revealed
    };
    qs.forEach((q) => s.asked.push(q.id));
    s.phase = 'fmReady';
  }
  const fmTeam = (s, slot) => team(s, s.fm.teams[slot]);
  const fmPlayer = (s, slot) => fmTeam(s, slot).players[s.fm.who[slot]];
  function fmPick(s, slot, idx) {
    if (s.phase !== 'fmReady' || slot < s.fm.turn || fmTeam(s, slot).players[idx] === undefined) return false;
    s.fm.who[slot] = idx;
  }
  function fmGo(s, now) {
    if (s.phase !== 'fmReady') return false;
    s.fm.at = 0;
    s.fm.seen = 1;
    s.fm.endsAt = now + FM.seconds * 1000;
    s.phase = 'fmPlay';
  }
  // idx: an answer, -1 for one that isn't on the board, or null to pass and come back later
  function fmAnswer(s, idx) {
    const f = s.fm;
    if (s.phase !== 'fmPlay') return false;
    if (idx !== null) f.given[f.turn][f.at] = { idx: idx };
    for (let k = 1; k <= FM.questions; k++) {
      const i = (f.at + k) % FM.questions;
      if (!f.given[f.turn][i]) { f.at = i; f.seen = Math.max(f.seen, i + 1); return undefined; }
    }
    s.phase = 'fmReview';
    return undefined;
  }
  function fmTime(s) {
    if (s.phase !== 'fmPlay') return false;
    s.phase = 'fmReview';
  }
  // The host can change any answer once that player's clock has stopped, even after it has
  // been revealed or the game has ended. `text` is what they said when it isn't on the board.
  function fmCanFix(s, slot) {
    if (!s.fm) return false;
    if (s.phase === 'final') return true;
    return s.phase === 'fmReview' ? slot <= s.fm.turn : s.phase === 'fmReady' && slot < s.fm.turn;
  }
  function fmFix(s, slot, i, idx, text) {
    if (!fmCanFix(s, slot)) return false;
    const before = fmPoints(s, slot);
    s.fm.given[slot][i] = idx === null ? null : { idx: idx, text: idx < 0 && text ? text : undefined };
    // once the game is over the points are already in the score
    if (s.phase === 'final') fmTeam(s, slot).score += (fmPoints(s, slot) - before) * s.fm.worth;
  }
  function fmReveal(s) {
    const f = s.fm;
    if (s.phase !== 'fmReview' || f.shown[f.turn] >= FM.questions) return false;
    f.shown[f.turn]++;
  }
  // on to the second player, or to the winner
  function fmNext(s) {
    const f = s.fm;
    if (s.phase !== 'fmReview' || f.shown[f.turn] < FM.questions) return false;
    if (f.turn) {
      f.worth = multiplier(s);
      [0, 1].forEach((slot) => { fmTeam(s, slot).score += fmPoints(s, slot) * f.worth; });
      s.phase = 'final';
      return undefined;
    }
    f.turn = 1;
    s.phase = 'fmReady';
    return undefined;
  }
  function fmResult(s, slot, i) {
    const g = s.fm.given[slot][i], a = g && s.fm.qs[i].answers[g.idx];
    return { text: a ? a.text : g ? g.text || 'Not on the board' : 'No answer', points: a ? a.points : 0 };
  }
  // survey points revealed so far, before multiplying
  function fmPoints(s, slot) {
    let n = 0;
    for (let i = 0; i < s.fm.shown[slot]; i++) n += fmResult(s, slot, i).points;
    return n;
  }
  // a team's score right now, with the Fast Money points as they are revealed
  function standing(s, id) {
    const live = s.phase.indexOf('fm') === 0;
    return team(s, id).score + (live ? fmPoints(s, s.fm.teams.indexOf(id)) * multiplier(s) : 0);
  }

  // Games saved before Fast Money became the last round: pick them up at the result.
  function upgrade(s) {
    if (s.fm && !s.fm.teams) { s.fm = null; s.phase = 'final'; }
    if (!s.theme) setTheme(s, 'spot'); // saved before there was a choice of looks
    return s;
  }

  // Buzzes belong to one opening of the buzzers in one round of one game.
  function buzzKey(s) {
    if (!s || s.phase !== 'faceoff' || !s.fo || s.fo.first) return null;
    return [s.gameId, s.round, s.fo.openAt].join('|');
  }

  return {
    THEMES, setTheme, MAX_STRIKES, freshState, other, team, multiplier, setup, intro, setQuestion, faceoffPlayer, setFaceoffPlayer, ask, buzzed,
    reopenBuzzers, faceoffTurn, hit, miss, choose, speakerName, revealNext, leaders, finish, tiebreak, buzzKey,
    FM, fmStart, fmTeam, fmPlayer, fmPick, fmGo, fmAnswer, fmTime, fmCanFix, fmFix, fmReveal, fmNext, fmResult, fmPoints, standing, upgrade,
  };
});
