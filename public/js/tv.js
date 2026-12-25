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

  function lobby() { return `<div class="mid">${logo}<p class="sub">Two families. One board. No mercy.</p></div>`; }

  function teams() {
    const side = (t) => `<div class="roster" style="--tc:${t.color}"><h2>${esc(t.name)}</h2><ul>${t.players.map((p) => `<li data-player="${esc(t.id + '|' + p)}">${esc(p)}</li>`).join('')}</ul></div>`;
    return `<div class="lineup">${side(state.teams[0])}
      <div class="scan"><img src="/buzz-qr.svg" alt=""><b>Scan for your buzzer</b><span>${esc(location.host)}/buzz</span></div>
      ${side(state.teams[1])}</div>`;
  }

  function intro() {
    const m = G.multiplier(state.round, state.rounds);
    const p = (t) => `<div class="fighter" data-player="${esc(t.id + '|' + G.faceoffPlayer(state, t.id))}" style="--tc:${t.color}"><b>${esc(G.faceoffPlayer(state, t.id))}</b><span>${esc(t.name)}</span><em>${t.score}</em></div>`;
    return `<div class="mid"><div class="roundno">Round ${state.round}</div><p class="sub">${m === 3 ? 'Triple points' : m === 2 ? 'Double points' : 'Face-off'}</p>
      <div class="versus">${p(state.teams[0])}<i>vs</i>${p(state.teams[1])}</div></div>`;
  }

  function board() {
    const n = state.q.answers.length, half = Math.ceil(n / 2);
    const card = (a, i) => `<div class="card" data-card="${i}"><div class="flip"><div class="front"><b>${i + 1}</b></div><div class="face"><span></span><b></b></div></div></div>`;
    const col = (from, to) => `<div class="cards">${state.q.answers.slice(from, to).map((a, i) => card(a, from + i)).join('')}</div>`;
    const side = (t) => `<div class="side" data-side="${t.id}" style="--tc:${t.color}"><h2>${esc(t.name)}</h2><div class="score"></div><p></p><div class="xs"></div></div>`;
    return `<div class="question"><span>${esc(state.q.question)}</span></div>
      <div class="arena">${side(state.teams[0])}<div class="board rows${half}">${col(0, half)}${col(half, n)}</div>${side(state.teams[1])}</div>
      <div class="foot"><div class="bankbox"><span>Bank</span><b></b></div><div class="say"></div></div>`;
  }
  // fill in the parts of the board that change, leaving the rest alone so flips animate
  function updateBoard() {
    const s = state;
    s.q.answers.forEach((a, i) => {
      const el = screenEl.querySelector(`[data-card="${i}"]`);
      if (s.open[i]) {
        el.querySelector('.face span').textContent = a.text;
        el.querySelector('.face b').textContent = a.points;
        shrink(el.querySelector('.face span'), 60);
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
    const m = G.multiplier(s.round, s.rounds);
    screenEl.querySelector('.bankbox b').textContent = s.bank + (m > 1 ? ' ×' + m : '');
    screenEl.querySelector('.say').innerHTML = say(turn);
  }
  function say(turn) {
    const s = state, nm = (id) => `<b style="color:${T(id).color}">${esc(T(id).name)}</b>`;
    switch (s.phase) {
      case 'faceoff': return turn ? `<b style="color:${T(turn).color}">${esc(G.faceoffPlayer(s, turn))}</b>, your answer?` : 'Hit your buzzer!';
      case 'choice': return `${nm(s.fo.winner)}: play or pass?`;
      case 'play': return `${nm(s.control)} on the board`;
      case 'steal': return `${nm(G.other(s, s.control))}: one guess to steal!`;
      case 'result': return `${nm(s.result.teamId)} ${s.result.stole ? 'steals' : 'wins'} ${s.result.pts} points!`;
    }
    return '';
  }

  function final() {
    const top = G.leaders(state), tie = top.length > 1;
    return `<div class="mid"><p class="sub">${tie ? 'After all that' : 'Winner of the rumble'}</p><div class="champ" style="--tc:${tie ? '#f4b52e' : top[0].color}">${tie ? "It's a tie!" : esc(top[0].name)}</div>
      <div class="versus">${state.teams.map((t) => `<div class="fighter" style="--tc:${t.color}"><b>${t.score}</b><span>${esc(t.name)}</span></div>`).join('<i>to</i>')}</div></div>`;
  }

  // make long text fit its box
  function shrink(el, px) {
    if (!el) return;
    for (let k = px; k >= px * 0.4; k -= 2) {
      el.style.fontSize = k + 'px';
      if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.parentNode.clientHeight + 1) return;
    }
  }
  function fitText() {
    [].forEach.call(screenEl.querySelectorAll('.question span'), (el) => shrink(el, 68));
    [].forEach.call(screenEl.querySelectorAll('.side h2'), (el) => shrink(el, 44));
    [].forEach.call(screenEl.querySelectorAll('.roster h2'), (el) => shrink(el, 60));
    [].forEach.call(screenEl.querySelectorAll('.fighter b'), (el) => shrink(el, 92));
    [].forEach.call(screenEl.querySelectorAll('.card.open .face span'), (el) => shrink(el, 60));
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
    const onBoard = ['faceoff', 'choice', 'play', 'steal', 'result'].indexOf(state.phase) >= 0;
    const draw = onBoard ? board : { lobby: lobby, teams: teams, intro: intro, final: final }[state.phase];
    const key = JSON.stringify([state.gameId, onBoard ? 'board' : state.phase, state.round, onBoard ? state.q.id : state.teams]);
    if (key !== drawn) {
      drawn = key;
      screenEl.className = onBoard ? 'on-board' : 'phase-' + state.phase;
      screenEl.innerHTML = draw();
      fitText();
    }
    if (onBoard) updateBoard();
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
  new window.Net({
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
