// Buzzers: which phone is which player, and who pressed first.
// Everyone can join, but only the two face-off players' buzzers are live.
// Phones only ever get what forPlayer() returns: never a question or an answer.
const Game = require('../public/js/game.js');

const SETTLE_MS = 350; // after the first buzz, wait this long for presses still on their way

class Buzzers {
  constructor({ onChange, now = Date.now, settleMs = SETTLE_MS }) {
    this.onChange = onChange;
    this.now = now;
    this.settleMs = settleMs;
    this.state = null;
    this.seats = new Map(); // pid -> { teamId, player, link, awake }
    this.links = new Map(); // pid -> newest connection
    this.removed = new Set(); // pids the host took off: they must pick again themselves
    this.done = null; // { key, list: [{ teamId, at }] }, final order
    this.waiting = null; // { key, list, timer } while presses may still be arriving
  }

  // the host sent a new game state
  setState(state) {
    if (this.state && this.state.gameId !== state.gameId) { this.seats.clear(); this.removed.clear(); this.done = null; }
    this.state = state;
    for (const [pid, seat] of this.seats) if (!this.exists(seat.teamId, seat.player)) this.seats.delete(pid);
    this.onChange();
  }

  exists(teamId, player) {
    const t = this.state && this.state.teams.find((x) => x.id === teamId);
    return !!t && t.players.includes(player);
  }
  online(seat) { return !!seat.link && seat.awake; }
  holder(teamId, player) { return [...this.seats].find(([, s]) => s.teamId === teamId && s.player === player) || null; }

  connect(pid, link) {
    this.links.set(pid, link);
    const seat = this.seats.get(pid);
    if (seat) { seat.link = link; seat.awake = true; this.onChange(); }
  }
  disconnect(pid, link) {
    if (this.links.get(pid) !== link) return; // already back on a newer connection
    this.links.delete(pid);
    const seat = this.seats.get(pid);
    if (seat) { seat.link = null; this.onChange(); }
  }
  setAwake(pid, link, awake) {
    const seat = this.seats.get(pid);
    if (!seat || seat.link !== link || seat.awake === awake) return;
    seat.awake = awake;
    this.onChange();
  }

  // Returns why not, or null when the phone is in. `auto` means the phone is taking back
  // the player it had (after a server restart), not someone choosing one.
  join(pid, link, { teamId, player, auto }) {
    if (!this.exists(teamId, player)) return 'gone';
    if (auto && this.removed.has(pid)) return 'removed';
    const held = this.holder(teamId, player);
    // a phone that is asleep or gone can be replaced, but only by someone choosing to
    if (held && held[0] !== pid && (auto || this.online(held[1]))) return 'taken';
    if (held) this.seats.delete(held[0]);
    this.removed.delete(pid);
    this.seats.set(pid, { teamId, player, link, awake: true });
    this.onChange();
    return null;
  }
  leave(pid) { if (this.seats.delete(pid)) this.onChange(); }
  remove(teamId, player) {
    const held = this.holder(teamId, player);
    if (!held) return;
    this.removed.add(held[0]);
    this.seats.delete(held[0]);
    this.onChange();
  }

  isUp(seat) { return !!seat && !!this.state.fo && Game.faceoffPlayer(this.state, seat.teamId) === seat.player; }

  // `at` is when the phone was pressed, in server time as worked out by the phone.
  press(pid, { key, at }) {
    const s = this.state;
    const seat = this.seats.get(pid);
    if (!seat || !key || key !== Game.buzzKey(s) || !this.isUp(seat)) return;
    if (this.done && this.done.key === key) return;
    const now = this.now();
    if (!Number.isFinite(at) || at > now) at = now;
    if (at < Math.min(s.fo.openAt || 0, now)) return;
    if (this.waiting && this.waiting.key !== key) { clearTimeout(this.waiting.timer); this.waiting = null; }
    if (!this.waiting) this.waiting = { key, list: [], timer: setTimeout(() => this.settle(), this.settleMs) };
    if (!this.waiting.list.some((b) => b.teamId === seat.teamId)) this.waiting.list.push({ teamId: seat.teamId, at });
  }
  settle() {
    const w = this.waiting;
    if (!w) return;
    clearTimeout(w.timer);
    this.waiting = null;
    w.list.sort((a, b) => a.at - b.at);
    this.done = { key: w.key, list: w.list };
    this.onChange();
  }

  testPress(pid) {
    const seat = this.seats.get(pid);
    return seat && ['teams', 'intro'].includes(this.state.phase) ? seat : null;
  }

  // for the TV and the host remote
  forScreens() {
    const key = Game.buzzKey(this.state);
    return {
      type: 'buzzers',
      key,
      list: key && this.done && this.done.key === key ? this.done.list : [],
      phones: [...this.seats.values()].map((s) => ({ teamId: s.teamId, player: s.player, online: this.online(s) })),
    };
  }

  // for one player's phone
  forPlayer(pid) {
    const s = this.state;
    const seat = this.seats.get(pid);
    const out = {
      type: 'view',
      gameId: s ? s.gameId : null,
      phase: s ? s.phase : 'lobby',
      theme: s ? s.theme : null,
      round: s ? s.round : 0,
      teams: s ? s.teams.map((t) => ({
        id: t.id, name: t.name, color: t.color, score: Game.standing(s, t.id),
        players: t.players.map((name) => {
          const held = this.holder(t.id, name);
          return { name, taken: !!held && this.online(held[1]) };
        }),
      })) : [],
      you: seat ? { teamId: seat.teamId, player: seat.player } : null,
      removed: this.removed.has(pid),
    };
    if (s && s.fo && s.teams.length) {
      out.up = s.teams.map((t) => ({ teamId: t.id, player: Game.faceoffPlayer(s, t.id) }));
      out.key = Game.buzzKey(s);
      out.openAt = s.fo.openAt;
      out.settled = !!(this.done && this.done.key === out.key);
      out.answering = Game.faceoffTurn(s) || (out.settled && out.key ? this.done.list[0].teamId : null);
    }
    return out;
  }
}

module.exports = { Buzzers };
