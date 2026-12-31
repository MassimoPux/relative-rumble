// TV display: draws whatever the host's state says, and plays the sounds.
// It has to run in smart TV browsers too; see test/tv-browser.test.js.
(function () {
  const G = window.Game;
  const S = window.Sound;
  const $ = (id) => document.getElementById(id);
  const screenEl = $('screen');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let state = null;
  let phones = [];
  let drawn = ''; // which layout is on screen, so small changes don't redraw (and re-animate) it

  // ---- high and low performance ----
  // Smart TVs have weak graphics, so they get "low": the same screens with no movement,
  // shadows or blur. The host can choose; "auto" goes by the browser.
  const WEAK_TV = /Tizen|SMART-?TV|Web0S|WebOS|HbbTV|BRAVIA|GoogleTV|Android TV|AFT[A-Z]|CrKey/i.test(navigator.userAgent)
    || !(window.CSS && CSS.supports('inset', '0'));
  function setMode(mode, theme) {
    const name = (mode === 'low' || (mode !== 'high' && WEAK_TV) ? 'low' : 'high') + ' ' + (theme === 'lunch' ? 'lunch' : 'spot');
    if (document.documentElement.className === name) return;
    document.documentElement.className = name;
    drawn = ''; // the other look has other sizes, so lay the screen out again
  }
  setMode('auto');

  // ---- scale the 1920x1080 stage to fit the screen ----
  function fit() {
    const k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    $('stage').style.transform = `translate(-50%, -50%) scale(${k})`;
  }
  window.addEventListener('resize', fit);
  fit();

  // ---- start overlay (needed so the browser allows sound) ----
  $('start').addEventListener('click', () => {
    S.unlock();
    $('start').remove();
    const el = document.documentElement;
    const goFull = el.requestFullscreen || el.webkitRequestFullscreen;
    const done = goFull && goFull.call(el);
    if (done && done.catch) done.catch(() => {});
    keepAwake();
  });
  let lock = null;
  function keepAwake() {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    navigator.wakeLock.request('screen').then((l) => { lock = l; }, () => {});
  }
  document.addEventListener('visibilitychange', keepAwake);

  // ---- screens ----
  const logo = '<div class="logo"><span>Relative</span><span>Rumble</span></div>';
  const T = (id) => G.team(state, id);

  function lobby() { return `<div class="mid"><div class="plate platter">${logo}</div><p class="ribbon">${state && state.theme === 'lunch' ? 'Lunch is served' : 'Families, take your places'}</p></div>`; }

  // a line never ends on the &
  const teamName = (t) => `<div class="nm"><h2>${esc(t.name.replace(/& /g, '&\u00a0'))}</h2></div>`;
  function teams() {
    const side = (t) => `<div class="team roster" style="--tc:${t.color}">${teamName(t)}<ul>${t.players.map((p) => `<li data-player="${esc(t.id + '|' + p)}">${esc(p)}</li>`).join('')}</ul></div>`;
    return `<div class="sheet">${side(state.teams[0])}
      <div class="scan"><h2>Scan for your buzzer</h2><img src="/buzz-qr.svg" alt=""><span>${esc(location.host)}/buzz</span></div>
      ${side(state.teams[1])}</div>`;
  }

  function intro() {
    const m = G.multiplier(state);
    const side = (t) => {
      const who = G.faceoffPlayer(state, t.id);
      return `<div class="team" data-player="${esc(t.id + '|' + who)}" style="--tc:${t.color}"><div class="who"><b>${esc(who)}</b></div><h2>${esc(t.name)}</h2><em>${t.score}</em></div>`;
    };
    return `<div class="sheet duel">${side(state.teams[0])}${side(state.teams[1])}
      <div class="roundcard"><h1>Round ${state.round}</h1><p>${m === 3 ? 'Triple points' : m === 2 ? 'Double points' : 'Face-off'}</p></div><div class="plate versus"><span>vs</span></div></div>`;
  }

  // answers sit under lids, up to four plates to a row
  function board() {
    const n = state.q.answers.length, per = n <= 4 ? 2 : n <= 6 ? 3 : 4;
    const card = (i) => `<div class="card" data-card="${i}"><div class="plate"><div class="dish"><span></span></div><b></b></div><div class="lid"><b>${i + 1}</b></div></div>`;
    let rows = '';
    for (let i = 0; i < n; i += per) {
      rows += '<div class="row">';
      for (let j = i; j < Math.min(n, i + per); j++) rows += card(j);
      rows += '</div>';
    }
    const side = (t) => `<div class="team side" data-side="${t.id}" style="--tc:${t.color}">${teamName(t)}<div class="score"></div><p></p><div class="xs"></div></div>`;
    return `<div class="sheet">${side(state.teams[0])}
      <div class="table"><div class="question"><span>${esc(state.q.question)}</span></div><div class="board per${per}">${rows}</div>
        <div class="foot"><div class="bankbox"><span>Bank</span><b></b></div><div class="say"></div></div></div>
      ${side(state.teams[1])}</div>`;
  }
  // fill in the parts of the board that change, leaving the rest alone so flips animate
  function updateBoard() {
    const s = state;
    s.q.answers.forEach((a, i) => {
      const el = screenEl.querySelector(`[data-card="${i}"]`);
      if (s.open[i]) {
        el.querySelector('.dish span').textContent = a.text;
        el.querySelector('.plate b').textContent = a.points;
        shrink(el.querySelector('.dish span'));
      }
      el.classList.toggle('open', s.open[i]);
    });
    const turn = G.faceoffTurn(s);
    s.teams.forEach((t) => {
      const el = screenEl.querySelector(`[data-side="${t.id}"]`);
      const active = { faceoff: turn, choice: s.fo.winner, play: s.control, steal: s.control && G.other(s, s.control), result: s.result && s.result.teamId }[s.phase];
      el.classList.toggle('active', active === t.id);
      el.querySelector('.score').textContent = t.score;
      el.querySelector('p').textContent = s.phase === 'faceoff' ? G.faceoffPlayer(s, t.id) : s.phase === 'play' && s.control === t.id ? G.speakerName(s) : '';
      el.querySelector('.xs').innerHTML = s.control === t.id ? '<i></i>'.repeat(s.strikes) : '';
    });
    const m = G.multiplier(s);
    screenEl.querySelector('.bankbox b').textContent = s.bank + (m > 1 ? ' ×' + m : '');
    screenEl.querySelector('.say').innerHTML = say(turn);
  }
  function say(turn) {
    const s = state, nm = (id) => `<b style="--tc:${T(id).color}">${esc(T(id).name)}</b>`;
    switch (s.phase) {
      case 'faceoff': return turn ? `<b style="--tc:${T(turn).color}">${esc(G.faceoffPlayer(s, turn))}</b>, your answer?` : 'Hit your buzzer!';
      case 'choice': return `${nm(s.fo.winner)}: play or pass?`;
      case 'play': return `${nm(s.control)} on the board`;
      case 'steal': return `${nm(G.other(s, s.control))}: one guess to steal!`;
      case 'result': return `${nm(s.result.teamId)} ${s.result.stole ? 'steals' : 'wins'} ${s.result.pts} points!`;
    }
    return '';
  }

  function final() {
    const top = G.leaders(state), tie = top.length > 1;
    return `<div class="mid"><div class="plate platter"><p>${tie ? 'After all that' : 'Winner of the rumble'}</p><div class="champ" style="--tc:${tie ? '#b8352a' : top[0].color}"><span>${tie ? "It's a tie!" : esc(top[0].name)}</span></div></div>
      <div class="result">${state.teams.map((t) => `<div style="--tc:${t.color}"><span>${esc(t.name)}</span><b>${t.score}</b></div>`).join('')}</div></div>`;
  }

  // ---- Fast Money ----
  function fast() {
    const f = state.fm, m = G.multiplier(state);
    const cell = (slot, i) => `<div class="fmcell" data-cell="${slot}-${i}"><span></span><b></b><div class="cover">${i + 1}</div></div>`;
    const name = (slot) => `<div class="team" data-name="${slot}" style="--tc:${G.fmTeam(state, slot).color}"></div>`;
    const tot = (slot) => { const t = G.fmTeam(state, slot); return `<div class="team tot" data-tot="${slot}" style="--tc:${t.color}"><div><span>${esc(t.name)}</span></div><b></b></div>`; };
    return `<div class="sheet fast"><div class="fmtop"><h1>Fast Money</h1><p>${m === 3 ? 'Triple points' : m === 2 ? 'Double points' : 'The final round'}</p><div class="plate clock"><b></b></div></div>
      <div class="fmrow fmhead"><div class="fmq"></div>${name(0)}${name(1)}</div>
      ${f.qs.map((q, i) => `<div class="fmrow" data-row="${i}"><div class="fmq"><span></span></div>${cell(0, i)}${cell(1, i)}</div>`).join('')}
      <div class="fmrow fmfoot"><div class="say"></div>${tot(0)}${tot(1)}</div></div>`;
  }
  let holdTimer = null;
  // `hold`: the newest answer is up but its points are still to come
  function updateFast(hold) {
    const s = state, f = s.fm, live = s.phase === 'fmPlay' || s.phase === 'fmReady';
    const newest = f.shown[f.turn] - 1;
    f.qs.forEach((q, i) => {
      const row = screenEl.querySelector(`[data-row="${i}"]`);
      // no peeking at questions before they are read out
      const text = row.querySelector('.fmq span'), show = s.phase === 'fmReview' || (s.phase === 'fmPlay' && i < f.seen);
      text.textContent = show ? q.question : '';
      if (show) shrink(text);
      row.classList.toggle('now', s.phase === 'fmPlay' && f.at === i);
      [0, 1].forEach((slot) => {
        const el = row.querySelector(`[data-cell="${slot}-${i}"]`), r = G.fmResult(s, slot, i);
        // the first player's answers are covered while the second one plays
        const open = i < f.shown[slot] && !(slot === 0 && f.turn === 1 && live);
        el.classList.toggle('open', open);
        el.querySelector('span').textContent = open ? r.text : '';
        el.querySelector('b').textContent = open && !(hold && slot === f.turn && i === newest) ? r.points : '';
        if (open) shrink(el.querySelector('span'));
      });
    });
    [0, 1].forEach((slot) => {
      const el = screenEl.querySelector(`[data-name="${slot}"]`);
      el.textContent = G.fmPlayer(s, slot);
      el.classList.toggle('on', f.turn === slot);
    });
    const m = G.multiplier(s), held = hold ? G.fmResult(s, f.turn, newest).points : 0;
    const score = (slot) => G.standing(s, f.teams[slot]) - (slot === f.turn ? held * m : 0);
    [0, 1].forEach((slot) => {
      const el = screenEl.querySelector(`[data-tot="${slot}"]`);
      el.querySelector('b').textContent = score(slot);
      shrink(el.querySelector('span'));
    });
    // how many survey answers the second player still needs to go in front
    const me = esc(G.fmPlayer(s, f.turn)), pts = G.fmPoints(s, f.turn) - held, need = Math.floor((score(0) - score(1)) / m) + 1;
    screenEl.querySelector('.say').innerHTML = s.phase === 'fmReady' ? (f.turn ? `Welcome back, ${me}!` : `${me} goes first`)
      : s.phase === 'fmPlay' ? `${me}, go!` : hold ? 'The survey says…'
        : !f.turn ? `${me}: ${pts}${m > 1 ? ' × ' + m : ''}` : score(0) === score(1) ? 'All tied up!' : need > 0 ? `${me} needs ${need} more` : `${me} takes the lead!`;
    clock();
  }
  let lastSecond = null;
  function clock() {
    const el = screenEl.querySelector('.clock b');
    if (!el || !state || !state.fm) return;
    const f = state.fm, full = G.FM.seconds;
    const left = state.phase === 'fmReady' ? full : state.phase === 'fmPlay' ? Math.max(0, Math.min(full, Math.ceil((f.endsAt - net.now()) / 1000))) : null;
    const text = left === null ? '–' : String(left);
    if (el.textContent !== text) el.textContent = text;
    if (state.phase === 'fmPlay' && left !== lastSecond) {
      lastSecond = left;
      if (left > 5) S.clock(left % 2); else if (left > 0) S.beep();
    }
  }
  setInterval(clock, 100);

  // make long text fit its box
  // starting from the size the stylesheet gives it
  function shrink(el) {
    if (!el) return;
    el.style.fontSize = '';
    const px = parseFloat(getComputedStyle(el).fontSize);
    for (let k = px; k >= px * 0.4; k -= 2) {
      el.style.fontSize = k + 'px';
      if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.parentNode.clientHeight + 1) return;
    }
  }
  const FIT = '.question span, .side h2, .roster h2, .who b, .duel h2, .champ span, .card.open .dish span';
  function fitText() {
    [].forEach.call(screenEl.querySelectorAll(FIT), shrink);
  }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', fitText);

  function showPhones() {
    [].forEach.call(screenEl.querySelectorAll('.roster [data-player]'), (el) => {
      el.classList.toggle('ready', phones.some((p) => p.online && p.teamId + '|' + p.player === el.dataset.player));
    });
  }

  function apply(next) {
    const prev = state;
    state = next;
    setMode(state.tvMode, state.theme);
    const onBoard = ['faceoff', 'choice', 'play', 'steal', 'result'].indexOf(state.phase) >= 0;
    const inFast = ['fmReady', 'fmPlay', 'fmReview'].indexOf(state.phase) >= 0;
    const draw = onBoard ? board : inFast ? fast : { lobby: lobby, teams: teams, intro: intro, final: final }[state.phase];
    const key = JSON.stringify([state.gameId, onBoard ? 'board' : inFast ? 'fast' : state.phase, state.round, onBoard ? state.q.id : state.teams]);
    if (key !== drawn) {
      drawn = key;
      screenEl.className = onBoard ? 'on-board' : 'phase-' + state.phase;
      screenEl.innerHTML = draw();
      fitText();
    }
    if (onBoard) updateBoard();
    clearTimeout(holdTimer);
    if (inFast) {
      // a new answer goes up first, and its points a moment later
      const fresh = !!(prev && prev.fm && prev.gameId === state.gameId && state.fm.turn === prev.fm.turn && state.fm.shown[state.fm.turn] > prev.fm.shown[state.fm.turn]);
      updateFast(fresh);
      if (fresh) {
        holdTimer = setTimeout(() => {
          updateFast(false);
          if (G.fmResult(state, state.fm.turn, state.fm.shown[state.fm.turn] - 1).points) S.ding(); else S.strike();
        }, 1100);
      }
    }
    showPhones();
    if (prev && prev.gameId === state.gameId) cues(prev, state);
  }

  // ---- sounds and the big X ----
  let xTimer = null;
  function bigX(n) {
    $('strikes').innerHTML = '<i></i>'.repeat(n);
    $('strikes').className = 'show';
    clearTimeout(xTimer);
    xTimer = setTimeout(() => { $('strikes').className = ''; }, 1500);
    S.strike();
  }
  function cues(a, b) {
    const count = (s) => s.open.filter(Boolean).length;
    if (a.phase !== b.phase && b.phase === 'intro') S.bell(3);
    if (a.phase !== b.phase && b.phase === 'final') { S.drumroll(1.2); setTimeout(S.fanfare, 1200); }
    if (a.phase === 'result' && b.phase === 'fmReady') S.fanfare();
    if (a.phase === 'fmReady' && b.phase === 'fmPlay') { lastSecond = null; S.bell(); }
    if (a.phase === 'fmPlay' && b.phase === 'fmReview') S.buzzer();
    if (b.fm) return;
    if (a.round !== b.round || !a.q || !b.q || a.q.id !== b.q.id) return;
    if (a.phase === 'intro' && b.phase === 'faceoff') S.reveal();
    if (b.phase === 'faceoff' && !a.fo.first && b.fo.first) S.buzz();
    if (count(b) > count(a)) S.ding();
    if (b.strikes > a.strikes) bigX(b.strikes);
    else if (a.phase === 'steal' && b.phase === 'result' && !b.result.stole) bigX(1);
    else if (b.fo.tries.length > a.fo.tries.length && b.fo.tries[b.fo.tries.length - 1].idx === null) bigX(1);
    if (a.phase !== 'result' && b.phase === 'result') setTimeout(b.result.stole ? S.jackpot : S.bigReveal, 900);
  }

  // ---- connection ----
  const net = new window.Net({
    role: 'tv',
    onWelcome(msg) { if (msg.state) apply(msg.state); },
    onState: apply,
    onOther(msg) {
      if (msg.type === 'buzzers') { phones = msg.phones; if (state) showPhones(); }
      if (msg.type === 'test_buzz') {
        [].forEach.call(screenEl.querySelectorAll('[data-player]'), (el) => {
          if (el.dataset.player !== msg.teamId + '|' + msg.player) return;
          S.buzz();
          el.classList.add('hit');
          setTimeout(() => el.classList.remove('hit'), 350);
        });
      }
    },
    onStatus(s) { $('status').textContent = s === 'connected' ? '' : 'Reconnecting…'; $('status').className = s === 'connected' ? '' : 'show'; },
  });
  screenEl.innerHTML = lobby();
})();
