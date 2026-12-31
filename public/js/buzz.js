// A player's phone: tap your name, then one big buzzer that goes live for your face-offs.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_ME = 'rr_player';

  function load() { try { return JSON.parse(localStorage.getItem(LS_ME)) || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(LS_ME, JSON.stringify(me)); } catch (e) {} }
  // me: { pid, seat: { gameId, teamId, player } }. The seat lets this phone take its
  // player back by itself if the server restarted.
  const me = load();
  if (!me.pid) { me.pid = Math.random().toString(36).slice(2) + Date.now().toString(36); save(); }

  let view = null;
  let press = null; // { key, at }: kept until the buzzers open again, so it can be sent again
  let taking = false; // asked for our old player back

  function hint(text, bad) { $('hint').textContent = text; $('hint').className = bad ? 'bad' : ''; }
  function sendPress() {
    if (press && view && view.key === press.key && !view.settled) net.send({ type: 'buzz', key: press.key, at: press.at });
  }

  // what the big button says: [class, big text, small text]
  function face() {
    const v = view, you = v.you;
    const up = (v.up || []).filter((u) => u.teamId === you.teamId)[0];
    const mine = !!up && up.player === you.player;
    if (v.phase === 'teams') return ['live', 'Test', 'Try your buzzer. The TV will react'];
    if (v.phase === 'intro') return mine ? ['live', "You're up!", 'Head to the front. Tap to test your buzzer'] : ['off', `${up.player} is up`, 'Cheer them on'];
    if (v.phase.indexOf('fm') === 0) return ['off', 'Fast Money', 'Watch the TV'];
    if (v.phase === 'final') return ['off', 'Game over', 'Thanks for playing'];
    if (v.phase !== 'faceoff') return ['off', `Round ${v.round}`, 'Watch the TV'];
    if (v.answering) {
      if (v.answering !== you.teamId) return ['off', 'Other team', 'They are answering'];
      return mine ? ['first', 'Answer!', "Say it out loud, it's your turn"] : ['off', `${up.player}'s turn`, 'No helping!'];
    }
    if (!mine) return ['off', `${up.player} is up`, 'Cheer them on'];
    if (press && press.key === v.key) return ['line', 'Buzzed!', 'Checking who was first…'];
    return ['live', 'Buzz!', 'Hit it as soon as you know one'];
  }

  function draw() {
    const v = view;
    if (!v) return;
    const seated = !!v.you, open = v.teams.length > 0;
    $('play').hidden = !seated;
    $('join').hidden = seated || !open;
    $('wait').hidden = seated || open;
    if (!seated) {
      $('teams').innerHTML = v.teams.map((t) => `<section style="--tc:${esc(t.color)}"><h2>${esc(t.name)}</h2><div class="names">${t.players.map((p) =>
        `<button data-team="${esc(t.id)}" data-player="${esc(p.name)}" ${p.taken ? 'disabled' : ''}>${esc(p.name)}</button>`).join('')}</div></section>`).join('');
      return;
    }
    const team = v.teams.filter((t) => t.id === v.you.teamId)[0];
    $('play').style.setProperty('--tc', team.color);
    $('my-name').textContent = v.you.player;
    $('my-team').textContent = `${team.name} · ${team.score}`;
    $('change').hidden = v.phase === 'faceoff';
    const f = face();
    $('buzzer').className = f[0];
    $('big').textContent = f[1];
    $('small').textContent = f[2];
  }

  function onPress(e) {
    const at = net.now(); // before anything else: this is the time that counts
    e.preventDefault();
    keepAwake();
    if (!view || !view.you || face()[0] !== 'live') return;
    if (view.phase === 'faceoff') {
      press = { key: view.key, at };
      sendPress();
      draw();
    } else {
      net.send({ type: 'test_buzz' });
      $('buzzer').classList.add('hit');
      setTimeout(() => $('buzzer').classList.remove('hit'), 200);
    }
    if (navigator.vibrate) navigator.vibrate(60);
  }
  // touchstart fires the moment the finger lands; a click waits for it to lift
  $('buzzer').addEventListener('touchstart', onPress, { passive: false });
  $('buzzer').addEventListener('mousedown', onPress);
  $('buzzer').addEventListener('keydown', (e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) onPress(e); });

  $('teams').addEventListener('click', (e) => {
    const b = e.target.closest('[data-team]');
    if (!b) return;
    keepAwake();
    if (!net.send({ type: 'join', teamId: b.dataset.team, player: b.dataset.player })) hint('No connection yet. Try again in a moment', true);
  });
  $('change').addEventListener('click', () => { me.seat = null; save(); net.send({ type: 'leave' }); });

  // keep the phone from locking while the buzzer is up
  let lock = null;
  function keepAwake() {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    navigator.wakeLock.request('screen').then((l) => { lock = l; }, () => {});
  }
  document.addEventListener('click', keepAwake);
  document.addEventListener('visibilitychange', () => {
    const awake = document.visibilityState === 'visible';
    net.send({ type: 'awake', awake });
    if (awake) keepAwake();
  });

  const net = new window.Net({
    role: 'player',
    pid: me.pid,
    onStatus(s) {
      const ok = s === 'connected';
      if (ok) taking = false;
      $('status').textContent = ok ? '' : 'Reconnecting…';
      $('status').className = ok ? '' : 'show';
    },
    onOther(msg) {
      if (msg.type === 'refused') {
        me.seat = null; save();
        hint(msg.reason === 'taken' ? 'Someone else is already playing as that name' : 'Tap your name', true);
        return;
      }
      if (msg.type !== 'view') return;
      view = msg;
      if (view.theme) {
        document.documentElement.className = view.theme;
        try { localStorage.setItem('rr_theme', view.theme); } catch (e) {}
      }
      if (press && view.key && press.key !== view.key) press = null;
      if (view.you) {
        taking = false;
        hint('Tap your name');
        me.seat = { gameId: view.gameId, teamId: view.you.teamId, player: view.you.player }; save();
      } else if (view.removed) {
        me.seat = null; save();
        hint('The host freed up your name. Tap it to join again', true);
      } else if (me.seat && me.seat.gameId === view.gameId && view.teams.length && !taking) {
        taking = true;
        net.send({ type: 'join', teamId: me.seat.teamId, player: me.seat.player, auto: true });
      }
      sendPress();
      draw();
    },
  });
})();
