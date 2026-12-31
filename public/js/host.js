// Host remote: runs the game. Every change builds a new state, saves it on
// this phone, and sends it to the server, which passes it to the TV.
(function () {
  const G = window.Game;
  const app = document.getElementById('app');
  const LS = { state: 'rr_state', history: 'rr_history', used: 'rr_used', pin: 'rr_pin', form: 'rr_form', mine: 'rr_mine', theme: 'rr_theme' };

  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }

  let state = G.upgrade(load(LS.state) || G.freshState());
  let history = (load(LS.history) || []).map(G.upgrade);
  let used = new Set(load(LS.used) || []); // questions played on other nights
  let form = load(LS.form) || { a: '', ap: '', b: '', bp: '', rounds: 3 };
  let questions = []; // the ones in play: built in, plus any made on this device
  let builtIn = [];
  let mine = [];
  let phones = [];
  let tvs = 0;
  let conn = 'connecting';
  let panel = null; // 'menu', 'join' or null
  let fixing = null; // Fast Money answer being edited: 'player-question'
  let showSurvey = false; // the full Fast Money survey, at the end
  let confirming = false; // "New game" needs a second tap

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (id) => G.team(state, id);

  // ---- committing state ----
  function publish(next) {
    next.version = (state.version || 0) + 1;
    next.at = net.now();
    state = next;
    save(LS.state, state);
    net.send({ type: 'state', state });
    render();
  }
  function act(fn, { undoable = true } = {}) {
    const next = clone(state);
    if (fn(next) === false) return;
    if (undoable) {
      history.push(state);
      if (history.length > 40) history.shift();
      save(LS.history, history);
    }
    publish(next);
  }
  function undo() {
    if (!history.length) return;
    const prev = history.pop();
    prev.tvMode = state.tvMode; // the look and TV setting aren't moves in the game
    G.setTheme(prev, state.theme);
    save(LS.history, history);
    publish(prev);
    toast('Undone');
  }

  // ---- questions ----
  // Questions made on the /questions page are kept on this device. One worded the same as
  // a built-in question replaces it.
  function gatherQuestions() {
    mine = load(LS.mine) || [];
    const own = new Set(mine.map((q) => q.id.toLowerCase()));
    questions = form.only && mine.length ? mine : [...mine, ...builtIn.filter((q) => !own.has(q.id.toLowerCase()))];
  }
  function pick() {
    const left = questions.filter((q) => !state.asked.includes(q.id));
    const fresh = left.filter((q) => !used.has(q.id));
    const from = fresh.length ? fresh : left;
    return from[Math.floor(Math.random() * from.length)] || null;
  }
  function markUsed(...ids) { ids.forEach((id) => used.add(id)); save(LS.used, [...used]); }
  const unasked = () => questions.filter((q) => !state.asked.includes(q.id));
  // five for Fast Money, ones never played before first
  function pickFive() {
    const mix = (list) => list.map((q) => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    const left = unasked();
    return [...mix(left.filter((q) => !used.has(q.id))), ...mix(left.filter((q) => used.has(q.id)))].slice(0, G.FM.questions);
  }
  // most rounds a game can have, keeping enough questions back for Fast Money
  const maxRounds = () => Math.max(1, Math.min(8, questions.length > G.FM.questions ? questions.length - G.FM.questions : questions.length));

  // ---- the lobby form ----
  const otherName = () => (state.theme === 'lunch' ? 'Blue Team' : 'Green Team');
  const names = (text) => text.split(/[\n,]+/).map((n) => n.replace(/\s+/g, ' ').trim().slice(0, 16)).filter(Boolean);
  function makeTeams() {
    const a = { name: form.a.trim().slice(0, 18) || 'Red Team', players: names(form.ap) };
    const b = { name: form.b.trim().slice(0, 18) || otherName(), players: names(form.bp) };
    for (const t of [a, b]) {
      if (!t.players.length) return toast(`Add at least one player to ${t.name}`);
      if (new Set(t.players.map((p) => p.toLowerCase())).size < t.players.length) return toast(`${t.name} has the same name twice`);
    }
    if (a.name.toLowerCase() === b.name.toLowerCase()) return toast('Give the teams different names');
    if (!questions.length) return toast('No questions loaded yet');
    const rounds = Math.min(form.rounds, maxRounds());
    act((s) => { G.setup(s, a, b, rounds, questions.length >= rounds + G.FM.questions); });
  }

  // ---- pieces ----
  const btn = (a, label, cls = '', data = '') => `<button class="btn ${cls}" data-a="${a}" ${data}>${label}</button>`;
  const chip = (t) => `<b class="tname" style="--tc:${t.color}">${esc(t.name)}</b>`;
  const phoneOf = (teamId, player) => phones.find((p) => p.teamId === teamId && p.player === player);
  const dot = (teamId, player) => { const p = phoneOf(teamId, player); return `<i class="dot ${p ? (p.online ? 'on' : 'off') : ''}"></i>`; };

  function header() {
    const round = state.phase.startsWith('fm') ? 'Fast Money' : state.round && state.phase !== 'final' ? `Round ${state.round} of ${state.rounds} · ×${G.multiplier(state)}` : 'Relative Rumble';
    return `<header><span class="conn ${conn === 'connected' ? 'ok' : 'bad'}"></span><b>${round}</b><span class="${tvs ? '' : 'warn'}">${tvs ? 'TV on' : 'No TV'}</span>
      ${btn('undo', 'Undo', 'small', history.length ? '' : 'disabled')}${btn('panel', 'Menu', 'small', 'data-id="menu"')}</header>
      ${state.teams.length ? `<div class="scores">${state.teams.map((t) => `<div style="--tc:${t.color}"><span>${esc(t.name)}</span><b>${G.standing(state, t.id)}</b></div>`).join('')}</div>` : ''}`;
  }

  // the board: tap an answer when somebody says it
  function board(live) {
    const s = state;
    return `<div class="qbox">${esc(s.q.question)}</div>
      <div class="answers">${s.q.answers.map((a, i) => `<button data-a="hit" data-id="${i}" class="${s.open[i] ? 'open' : ''}" ${live && !s.open[i] ? '' : 'disabled'}><span>${i + 1}. ${esc(a.text)}</span><b>${a.points}</b></button>`).join('')}</div>`;
  }
  const bank = () => `<p class="bank">In the bank: <b>${state.bank}</b>${G.multiplier(state) > 1 ? ` × ${G.multiplier(state)}` : ''}</p>`;

  function faceoffPicker(t) {
    const up = G.faceoffPlayer(state, t.id);
    return `<div class="pickup" style="--tc:${t.color}">${chip(t)}<div class="chips">${t.players.map((p, i) =>
      `<button data-a="up" data-id="${t.id}" data-i="${i}" class="${p === up ? 'on' : ''}">${dot(t.id, p)}${esc(p)}</button>`).join('')}</div></div>`;
  }

  function body() {
    const s = state;
    switch (s.phase) {
      case 'lobby': {
        const max = maxRounds();
        const rounds = Math.min(form.rounds, max);
        const field = (k, label, ph, area) => `<label>${label}${area ? `<textarea data-f="${k}" rows="3" placeholder="${ph}">${esc(form[k])}</textarea>` : `<input data-f="${k}" maxlength="18" placeholder="${ph}" value="${esc(form[k])}">`}</label>`;
        return `<h1>Set up the teams</h1>
          <section class="corner" style="--tc:${G.THEMES[state.theme][0]}">${field('a', 'Team name', 'Red Team')}${field('ap', 'Players, in face-off order', 'Ana, Ben, Cass', true)}</section>
          <section class="corner" style="--tc:${G.THEMES[state.theme][1]}">${field('b', 'Team name', otherName())}${field('bp', 'Players, in face-off order', 'Dan, Ella, Finn', true)}</section>
          <div class="stepper"><span>Rounds <small>${questions.length >= rounds + G.FM.questions ? 'then Fast Money decides it' : 'not enough questions for Fast Money'}</small></span>${btn('rounds', '−', 'small', `data-id="-1" ${rounds <= 1 ? 'disabled' : ''}`)}<b>${rounds}</b>${btn('rounds', '+', 'small', `data-id="1" ${rounds >= max ? 'disabled' : ''}`)}</div>
          ${mine.length ? `<h3>Questions</h3><div class="seg">${btn('source', `All ${mine.length + builtIn.filter((q) => !mine.some((m) => m.id.toLowerCase() === q.id.toLowerCase())).length}`, form.only ? '' : 'on', 'data-id=""')}${btn('source', `Only my ${mine.length}`, form.only ? 'on' : '', 'data-id="mine"')}</div>` : ''}
          <a class="btn plain" href="/questions">${mine.length ? 'Add or edit my questions' : 'Make your own questions'}</a>
          ${btn('makeTeams', 'Make the teams', 'primary')}`;
      }
      case 'teams':
        return `<h1>Get your buzzers</h1><p>Players scan the code on the TV and tap their name. A green dot means their phone is ready. No phone? You can score the buzz by hand.</p>
          ${s.teams.map((t) => `<div class="pickup" style="--tc:${t.color}">${chip(t)}<div class="chips">${t.players.map((p) => `<button disabled>${dot(t.id, p)}${esc(p)}</button>`).join('')}</div></div>`).join('')}
          ${btn('panel', 'Show the code on this phone', '', 'data-id="join"')}
          ${btn('intro', 'Start round 1', 'primary')}`;
      case 'intro':
        return `<h1>Face-off</h1>${s.teams.map(faceoffPicker).join('')}
          <p class="secret">Only you can see this question:</p><div class="qbox">${esc(s.q.question)}</div>
          ${btn('ask', 'Show question and open buzzers', 'primary')}
          ${btn('swap', 'Swap for another question', 'plain', questions.some((q) => !s.asked.includes(q.id)) ? '' : 'disabled')}`;
      case 'faceoff': {
        const turn = G.faceoffTurn(s);
        if (!turn) return `<h1>Waiting for a buzz…</h1>${board(false)}<p>Buzzers not working? Tap who was first:</p>
          <div class="row">${s.teams.map((t) => `<button class="btn team" style="--tc:${t.color}" data-a="buzzed" data-id="${t.id}">${esc(G.faceoffPlayer(s, t.id))}</button>`).join('')}</div>`;
        const last = s.fo.tries.length % 2 ? s.fo.tries[s.fo.tries.length - 1] : null;
        const why = last ? (last.idx === null ? 'Any answer on the board wins it.' : `Needs to beat number ${last.idx + 1}.`) : (s.fo.tries.length ? 'Both missed, so the next players answer.' : 'Buzzed first!');
        return `<div class="turn" style="--tc:${T(turn).color}"><b>${esc(G.faceoffPlayer(s, turn))}</b><span>${esc(T(turn).name)} · ${why}</span></div>
          ${board(true)}${btn('miss', 'Not on the board', 'danger')}
          ${s.fo.tries.length ? '' : btn('reopen', 'False start: reopen the buzzers', 'plain')}`;
      }
      case 'choice': {
        const w = T(s.fo.winner);
        return `<div class="turn" style="--tc:${w.color}"><b>${esc(w.name)}</b><span>won the face-off. Play or pass?</span></div>
          ${btn('play', 'Play: they take the board', 'primary')}${btn('pass', `Pass: ${esc(T(G.other(s, w.id)).name)} has to play`)}${board(false)}`;
      }
      case 'play': {
        const t = T(s.control);
        return `<div class="turn" style="--tc:${t.color}"><b>${esc(G.speakerName(s))}</b><span>${esc(t.name)} · strikes: ${s.strikes} of ${G.MAX_STRIKES}</span></div>
          ${board(true)}${bank()}${btn('miss', `Strike ${s.strikes + 1}`, 'danger')}`;
      }
      case 'steal': {
        const t = T(G.other(s, s.control));
        return `<div class="turn" style="--tc:${t.color}"><b>${esc(t.name)}</b><span>One guess to steal the bank. They can talk it over.</span></div>
          ${board(true)}${bank()}${btn('miss', 'Wrong: no steal', 'danger')}`;
      }
      case 'result': {
        const r = s.result, t = T(r.teamId), hidden = s.open.includes(false), lastRound = s.round >= s.rounds;
        return `<div class="turn" style="--tc:${t.color}"><b>+${r.pts} to ${esc(t.name)}</b><span>${r.stole ? 'Stolen!' : 'Round won'}</span></div>
          ${board(false)}${hidden ? btn('reveal', 'Turn over the next answer', 'primary') : ''}
          ${lastRound && s.fast && unasked().length >= G.FM.questions ? btn('fmStart', 'On to Fast Money', hidden ? '' : 'primary') : lastRound ? btn('finish', 'Show the winner', hidden ? '' : 'primary') : btn('intro', `Start round ${s.round + 1}`, hidden ? '' : 'primary')}`;
      }
      case 'final': {
        const top = G.leaders(s), more = questions.some((q) => !s.asked.includes(q.id));
        const review = s.fm ? `<h2>Fast Money</h2><p>Judged one wrong? Tap it to edit. The scores and the winner update on the TV.</p>
          ${answerRows(0)}${answerRows(1)}${btn('survey', showSurvey ? 'Hide the survey answers' : 'See all the survey answers')}${showSurvey ? survey() : ''}` : '';
        return (top.length > 1 ? `<h1>It's a tie!</h1>${more ? btn('tiebreak', 'Play a tiebreaker round', 'primary') : '<p>There are no questions left for a tiebreaker, so you can call it a draw.</p>'}${btn('newGame', 'New game')}`
          : `<div class="turn" style="--tc:${top[0].color}"><b>${esc(top[0].name)}</b><span>wins the rumble!</span></div>${btn('newGame', 'New game', 'primary')}`) + review;
      }
      case 'fmReady': case 'fmPlay': case 'fmReview': return fastMoney();
    }
    return '';
  }

  // one player's five answers; tap one to edit it
  function answerRows(slot) {
    const f = state.fm, t = G.fmTeam(state, slot);
    return `<h3 class="tname" style="--tc:${t.color}">${esc(G.fmPlayer(state, slot))} · ${esc(t.name)}</h3><div class="answers">${f.qs.map((q, i) => {
      const r = G.fmResult(state, slot, i), key = `${slot}-${i}`, given = f.given[slot][i];
      return `<button data-a="fmOpen" data-id="${key}" class="${i < f.shown[slot] ? 'open' : ''}"><span><small>${esc(q.question)}</small>${esc(r.text)}</span><b>${r.points}</b><em>${fixing === key ? 'Close' : 'Edit'}</em></button>
        ${fixing === key ? `<div class="fix"><p>What did they say?</p>${q.answers.map((x, k) => `<button data-a="fmFix" data-id="${k}" class="${given && given.idx === k ? 'on' : ''}"><span>${esc(x.text)}</span><b>${x.points}</b></button>`).join('')}
          <label>Something else (scores 0)<input id="said" maxlength="28" placeholder="Type what they said" value="${esc(given && given.idx < 0 && given.text ? given.text : '')}"></label>
          <div class="row">${btn('fmFix', 'Not on the board', 'danger', 'data-id="-1"')}${btn('fmFix', 'No answer', '', 'data-id="none"')}</div></div>` : ''}`;
    }).join('')}</div>`;
  }
  // every survey answer for the five questions, with who said what
  function survey() {
    const f = state.fm;
    return f.qs.map((q, i) => `<div class="qbox">${esc(q.question)}</div><ol class="survey">${q.answers.map((x, k) => `<li><span>${esc(x.text)}${[0, 1].map((slot) => {
      const g = f.given[slot][i];
      return g && g.idx === k ? `<i style="--tc:${G.fmTeam(state, slot).color}">${esc(G.fmPlayer(state, slot))}</i>` : '';
    }).join('')}</span><b>${x.points}</b></li>`).join('')}</ol>`).join('');
  }

  function fastMoney() {
    const s = state, f = s.fm, t = G.fmTeam(s, f.turn), me = esc(G.fmPlayer(s, f.turn)), second = esc(G.fmPlayer(s, 1)), m = G.multiplier(s);
    if (s.phase === 'fmReady') {
      const picker = (slot) => { const pt = G.fmTeam(s, slot); return `<div class="pickup" style="--tc:${pt.color}"><b class="tname">${esc(pt.name)} · ${slot ? 'second' : 'first'}</b><div class="chips">${pt.players.map((p, i) =>
        `<button data-a="fmPick" data-id="${slot}" data-i="${i}" class="${f.who[slot] === i ? 'on' : ''}">${esc(p)}</button>`).join('')}</div></div>`; };
      return `<h1>Fast Money</h1>${f.turn ? `${picker(1)}<p>Bring ${second} back in. ${esc(G.fmPlayer(s, 0))}'s answers are covered up on the TV.</p>`
        : `<p>The deciding round. One player from each team answers the same five questions, and every point is worth ×${m}.</p>${picker(0)}${picker(1)}<p><b>Send ${second} out of the room</b> so they can't hear the answers.</p>`}
        <p>Read each question aloud and tap what they say. You can edit the answers when the clock stops.</p>
        ${btn('fmGo', `Start ${me}'s ${G.FM.seconds} seconds`, 'primary')}${f.turn ? answerRows(0) : ''}`;
    }
    if (s.phase === 'fmPlay') {
      const left = f.given[f.turn].filter((g) => !g).length;
      return `<div class="fmhead"><b data-clock>${clockLeft()}</b><span>${me} · question ${f.at + 1} of ${G.FM.questions}</span></div>
        <div class="qbox">${esc(f.qs[f.at].question)}</div>
        <div class="answers">${f.qs[f.at].answers.map((x, k) => `<button data-a="fmAnswer" data-id="${k}"><span>${esc(x.text)}</span><b>${x.points}</b></button>`).join('')}</div>
        <div class="row">${btn('fmAnswer', 'Not on the board', 'danger', 'data-id="-1"')}${btn('fmPass', 'Pass', '', left > 1 ? '' : 'disabled')}</div>`;
    }
    const n = f.shown[f.turn], done = n >= G.FM.questions, pts = G.fmPoints(s, f.turn);
    return `<div class="turn" style="--tc:${t.color}"><b>${me}: ${pts} × ${m} = ${pts * m}</b><span>${esc(t.name)} · ${G.standing(s, t.id)} in total</span></div>
      <p>${done ? 'Need to fix one? Tap it to edit.' : 'Tap any answer to edit it, then reveal them one at a time.'}</p>
      ${done ? btn('fmNext', f.turn ? 'Show the winner' : 'On to the second player', 'primary') : btn('fmReveal', `Reveal answer ${n + 1}`, 'primary')}
      ${answerRows(f.turn)}${f.turn ? answerRows(0) : ''}`;
  }
  const clockLeft = () => Math.max(0, Math.ceil((state.fm.endsAt - net.now()) / 1000));

  function sheet() {
    if (!panel) return '';
    const inner = panel === 'join' ? `<h2>Get your buzzer</h2><img class="qr" src="/buzz-qr.svg" alt="QR code for the buzzer page"><p class="center">${esc(location.host)}/buzz</p>`
      : `<h2>Menu</h2>${btn('panel', 'Show the buzzer code', '', 'data-id="join"')}
        ${state.teams.map((t) => `<div class="stepper">${chip(t)}${btn('adjust', '−5', 'small', `data-id="${t.id}" data-i="-5"`)}<b>${t.score}</b>${btn('adjust', '+5', 'small', `data-id="${t.id}" data-i="5"`)}</div>`).join('')}
        <h3>Look</h3><div class="seg">${[['spot', 'Spotlight'], ['lunch', 'Long Lunch']].map(([k, label]) => btn('theme', label, state.theme === k ? 'on' : '', `data-id="${k}"`)).join('')}</div>
        <h3>TV performance</h3><div class="seg">${[['auto', 'Auto'], ['high', 'High'], ['low', 'Low']].map(([k, label]) => btn('tvMode', label, (state.tvMode || 'auto') === k ? 'on' : '', `data-id="${k}"`)).join('')}</div><p>Low turns off movement and shadows. Use it if the TV is slow or jerky.</p>
        ${phones.length ? `<h3>Phones</h3><p>Tap a name to free it up for another phone.</p><div class="chips">${phones.map((p) => `<button data-a="kick" data-id="${p.teamId}" data-player="${esc(p.player)}">${dot(p.teamId, p.player)}${esc(p.player)}</button>`).join('')}</div>` : ''}
        ${btn('resetUsed', `Forget which questions were played (${used.size})`)}
        ${btn('newGame', confirming ? 'Tap again to end this game' : 'New game', confirming ? 'danger' : 'warn')}`;
    return `<div class="back" data-a="panel" data-id=""></div><aside>${inner}${btn('panel', 'Close', 'plain', 'data-id=""')}</aside>`;
  }

  function render() {
    document.documentElement.className = state.theme;
    try { localStorage.setItem(LS.theme, state.theme); } catch {}
    const y = window.scrollY;
    app.innerHTML = `${header()}<main>${body()}</main>${sheet()}`;
    window.scrollTo(0, y);
  }

  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 2200);
  }

  // ---- taps ----
  const now = () => net.now();
  const A = {
    undo,
    panel: (id) => { panel = id || null; confirming = false; render(); },
    rounds: (d) => { form.rounds = Math.max(1, Math.min(maxRounds(), Math.min(form.rounds, maxRounds()) + Number(d))); save(LS.form, form); render(); },
    source: (which) => { form.only = !!which; save(LS.form, form); gatherQuestions(); render(); },
    makeTeams,
    intro: () => { const q = pick(); if (q) act((s) => G.intro(s, q)); else toast('No questions left'); },
    tiebreak: () => { const q = pick(); if (q) act((s) => G.tiebreak(s, q)); },
    swap: () => { const q = pick(); if (q) act((s) => G.setQuestion(s, q)); },
    up: (id, i) => act((s) => G.setFaceoffPlayer(s, id, Number(i))),
    ask: () => { act((s) => G.ask(s, now())); markUsed(state.q.id); },
    buzzed: (id) => act((s) => G.buzzed(s, id), { undoable: false }),
    reopen: () => act((s) => G.reopenBuzzers(s, now()), { undoable: false }),
    hit: (i) => act((s) => G.hit(s, Number(i))),
    miss: () => act((s) => G.miss(s)),
    play: () => act((s) => G.choose(s, true)),
    pass: () => act((s) => G.choose(s, false)),
    reveal: () => act((s) => G.revealNext(s)),
    finish: () => act((s) => G.finish(s)),
    fmStart: () => { showSurvey = false; fixing = null; act((s) => G.fmStart(s, pickFive())); },
    fmPick: (slot, i) => act((s) => G.fmPick(s, Number(slot), Number(i))),
    fmGo: () => { fixing = null; act((s) => G.fmGo(s, now())); markUsed(...state.fm.qs.map((q) => q.id)); },
    fmAnswer: (i) => act((s) => G.fmAnswer(s, Number(i))),
    fmPass: () => act((s) => G.fmAnswer(s, null)),
    fmOpen: (key) => { fixing = fixing === key ? null : key; render(); },
    fmFix: (i) => {
      const [slot, q] = fixing.split('-').map(Number), said = document.getElementById('said').value.replace(/\s+/g, ' ').trim();
      fixing = null;
      act((s) => G.fmFix(s, slot, q, i === 'none' ? null : Number(i), said));
    },
    survey: () => { showSurvey = !showSurvey; render(); },
    fmReveal: () => { fixing = null; act((s) => G.fmReveal(s)); },
    fmNext: () => act((s) => G.fmNext(s)),
    adjust: (id, d) => act((s) => { G.team(s, id).score += Number(d); }),
    kick: (id, i, player) => net.send({ type: 'remove_player', teamId: id, player }),
    theme: (name) => act((s) => G.setTheme(s, name), { undoable: false }),
    tvMode: (mode) => act((s) => { s.tvMode = mode; }, { undoable: false }),
    resetUsed: () => { used.clear(); save(LS.used, []); toast('All questions are fresh again'); render(); },
    newGame: () => {
      if (state.phase !== 'final' && !confirming) { confirming = true; render(); return; }
      confirming = false; panel = null; history = []; save(LS.history, history);
      publish({ ...G.freshState(), tvMode: state.tvMode, theme: state.theme });
    },
  };
  // the Fast Money clock; when it runs out the turn ends by itself
  setInterval(() => {
    if (state.phase !== 'fmPlay') return;
    const el = document.querySelector('[data-clock]');
    if (el) el.textContent = clockLeft();
    if (net.now() >= state.fm.endsAt) act((s) => G.fmTime(s), { undoable: false });
  }, 200);
  // For a moment after a move, other taps are ignored, so an accidental double tap
  // can't hit the next screen's button or count two strikes.
  const STEPS = new Set(['makeTeams', 'intro', 'tiebreak', 'ask', 'buzzed', 'hit', 'miss', 'play', 'pass', 'reveal', 'finish', 'undo', 'fmStart', 'fmGo', 'fmAnswer', 'fmPass', 'fmReveal', 'fmNext']);
  let lastStep = 0;
  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled || Date.now() - lastStep < 400) return;
    if (STEPS.has(b.dataset.a)) lastStep = Date.now();
    A[b.dataset.a](b.dataset.id, b.dataset.i, b.dataset.player);
  });
  app.addEventListener('input', (e) => { const k = e.target.dataset.f; if (k) { form[k] = e.target.value; save(LS.form, form); } });

  // ---- keep the phone screen on during the game ----
  let lock = null;
  function keepAwake() {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    navigator.wakeLock.request('screen').then((l) => { lock = l; }, () => {});
  }
  document.addEventListener('visibilitychange', keepAwake);
  document.addEventListener('click', keepAwake, true);

  // ---- connection ----
  // a redraw would throw away the cursor, so the lobby form isn't redrawn while typing
  const typing = () => !!(document.activeElement && (document.activeElement.dataset.f || document.activeElement.id === 'said'));
  const refresh = () => { if (!typing()) render(); };
  function adopt(remote) {
    if (remote.gameId !== state.gameId) { history = []; save(LS.history, history); }
    state = G.upgrade(remote);
    save(LS.state, state);
  }
  const net = new window.Net({
    role: 'host',
    pin: localStorage.getItem(LS.pin) || '',
    onStatus(s) { conn = s; const el = document.querySelector('.conn'); if (el) el.className = 'conn ' + (s === 'connected' ? 'ok' : 'bad'); },
    onWelcome(msg) {
      builtIn = msg.questions || [];
      gatherQuestions();
      const r = msg.state;
      if (r && (r.gameId === state.gameId ? r.version > state.version : (r.at || 0) > (state.at || 0))) adopt(r);
      else net.send({ type: 'state', state }); // the server restarted or is behind: send our copy
      refresh();
    },
    onState(remote) { if (remote) { adopt(remote); render(); } }, // another remote made a move
    onOther(msg) {
      if (msg.type !== 'buzzers') return;
      phones = msg.phones;
      if (msg.list.length && msg.key === G.buzzKey(state)) A.buzzed(msg.list[0].teamId);
      else refresh();
    },
    onPresence(p) { if (tvs !== p.tvs) { tvs = p.tvs; refresh(); } },
    onAuthError() {
      const pin = prompt('Enter the host PIN');
      if (pin != null) { localStorage.setItem(LS.pin, pin); location.reload(); }
    },
  });

  // questions changed in another tab on this device
  window.addEventListener('storage', (e) => { if (e.key === LS.mine) { gatherQuestions(); refresh(); } });

  gatherQuestions();
  render();
})();
