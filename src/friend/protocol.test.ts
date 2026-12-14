import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  DAY,
  canMate,
  LIVE_GRACE,
  clockLeft,
  dailyDeadline,
  flagState,
  liveClock,
  merge,
  parseSeatState,
  takebackTarget,
  type FriendTC,
  type SeatState,
  type Setup,
} from './protocol';

const live: FriendTC = { kind: 'live', base: 60_000, inc: 2_000 };
const setup = (tc: FriendTC = live, hostColor: 'white' | 'black' = 'white'): Setup => ({ gid: 'g1', tc, hostColor, created: 1000 });

function seat(seatName: 'host' | 'guest', moves: string[], extra: Partial<SeatState> = {}, su: Setup = setup()): SeatState {
  return {
    v: 1,
    gid: 'g1',
    seat: seatName,
    seq: 1,
    t: 0,
    name: seatName === 'host' ? 'Ann' : 'Bo',
    ...(seatName === 'host' ? { setup: su } : {}),
    moves: moves.map((u, i) => ({ u, t: 1000 + i * 1000 })),
    cuts: [],
    ...extra,
  };
}

describe('merge', () => {
  it('takes each ply from the side that played it', () => {
    // host is white: white plies come from the host, black plies from the guest
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3']);
    const guest = seat('guest', ['e2e4', 'e7e5']);
    const g = merge(host, guest);
    expect(g.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(g.turn).toBe('black');
    expect(g.names).toEqual({ white: 'Ann', black: 'Bo' });
  });

  it("ignores a move a seat claims for the other side", () => {
    // the host (white) writes a black reply the guest never made
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3']);
    const guest = seat('guest', ['e2e4']);
    expect(merge(host, guest).moves.map((m) => m.uci)).toEqual(['e2e4']);
  });

  it('rejects an illegal move and stops there', () => {
    const host = seat('host', ['e2e5']);
    const g = merge(host, seat('guest', []));
    expect(g.moves).toEqual([]);
    expect(g.rejected[0]).toMatchObject({ seat: 'host', ply: 0, why: 'illegal' });
  });

  it("rejects a move made on a different line (the mover's list doesn't match)", () => {
    const host = seat('host', ['e2e4', 'c7c5', 'g1f3']); // host thinks black played c5
    const guest = seat('guest', ['e2e4', 'e7e5']);
    const g = merge(host, guest);
    expect(g.moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5']);
    expect(g.rejected[0]).toMatchObject({ seat: 'host', ply: 2, why: 'off-line' });
  });

  it('works with the host as black', () => {
    const su = setup(live, 'black');
    const host = seat('host', ['d2d4', 'd7d5'], {}, su);
    const guest = seat('guest', ['d2d4']);
    expect(merge(host, guest).moves.map((m) => m.san)).toEqual(['d4', 'd5']);
    expect(merge(host, guest).colors).toEqual({ host: 'black', guest: 'white' });
  });

  it('needs the setup (the host) to show a game', () => {
    expect(merge(undefined, seat('guest', ['e2e4'])).setup).toBeUndefined();
  });

  it('finds checkmate on the board (fool’s mate)', () => {
    const host = seat('host', ['f2f3', 'e7e5', 'g2g4'], {}, setup(live, 'white'));
    const guest = seat('guest', ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    const g = merge(host, guest);
    expect(g.result).toEqual({ winner: 'black', reason: 'checkmate', at: 4 });
  });
});

describe('takebacks', () => {
  it('a cut shortens the game; the stale seat is trusted only below it', () => {
    // white (host) played Nf3, asked to take it back; black (guest) accepted: cut to 2
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3']);
    const guest = seat('guest', ['e2e4', 'e7e5'], { cuts: [2] });
    const g = merge(host, guest);
    expect(g.moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5']);
    expect(g.cuts).toEqual([2]);
    expect(g.turn).toBe('white');
  });

  it('a stale event from before the takeback does not bring the move back', () => {
    // after the takeback white played Bc4 instead; a relay then delivers the host's old event with Nf3
    const newHost = seat('host', ['e2e4', 'e7e5', 'f1c4'], { cuts: [2], seq: 3 });
    const guest = seat('guest', ['e2e4', 'e7e5'], { cuts: [2] });
    expect(merge(newHost, guest).moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Bc4']);
    // the merge is given the old host state (as if it were the latest seen): Nf3 stays out
    const oldHost = seat('host', ['e2e4', 'e7e5', 'g1f3'], { seq: 2 });
    expect(merge(oldHost, guest).moves.map((m) => m.san)).toEqual(['e4', 'e5']);
  });

  it('two takebacks: a seat that missed both is trusted below the lower cut', () => {
    // the game went back to 3, then to 1; black then played c5 instead of e5
    const guest = seat('guest', ['e2e4', 'c7c5'], { cuts: [3, 1] });
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5']); // saw neither cut
    expect(merge(host, guest).moves.map((m) => m.uci)).toEqual(['e2e4', 'c7c5']);
  });

  it('a takeback offer stands only on the position it was made in', () => {
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3'], { offer: { id: 'o1', type: 'takeback', at: 3, to: 2 } });
    const guest = seat('guest', ['e2e4', 'e7e5']);
    expect(merge(host, guest).offer).toMatchObject({ id: 'o1', type: 'takeback', from: 'host', color: 'white', to: 2 });
    const guestMoved = seat('guest', ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(merge(host, guestMoved).offer).toBeUndefined();
  });

  it('takebackTarget undoes my last move (one ply, or two when the friend replied)', () => {
    const g = merge(seat('host', ['e2e4', 'e7e5', 'g1f3']), seat('guest', ['e2e4', 'e7e5']));
    expect(takebackTarget(g, 'white')).toBe(2);
    expect(takebackTarget(g, 'black')).toBe(1);
    expect(takebackTarget(merge(seat('host', []), seat('guest', [])), 'white')).toBeUndefined();
  });
});

describe('offers and results', () => {
  it('a draw offer made with my move stands until the friend moves', () => {
    const offer = { id: 'd1', type: 'draw' as const, at: 2 };
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3'], { offer });
    expect(merge(host, seat('guest', ['e2e4', 'e7e5'])).offer?.id).toBe('d1');
    expect(merge(host, seat('guest', ['e2e4', 'e7e5', 'g1f3', 'b8c6'])).offer).toBeUndefined();
  });

  it('an accepted draw ends the game; a declined one is listed', () => {
    const host = seat('host', ['e2e4'], { offer: { id: 'd1', type: 'draw', at: 1 } });
    const accepted = merge(host, seat('guest', ['e2e4'], { answer: { id: 'd1', accept: true }, end: { reason: 'agreement', at: 1, t: 5 } }));
    expect(accepted.result).toEqual({ winner: null, reason: 'agreement', at: 1 });
    expect(accepted.offer).toBeUndefined();
    const declined = merge(host, seat('guest', ['e2e4'], { answer: { id: 'd1', accept: false } }));
    expect(declined.result).toBeUndefined();
    expect(declined.answered).toEqual([expect.objectContaining({ id: 'd1', accept: false, from: 'host' })]);
  });

  it('resign: the other side wins', () => {
    const g = merge(seat('host', ['e2e4']), seat('guest', ['e2e4'], { end: { reason: 'resign', at: 1, t: 0 } }));
    expect(g.result).toEqual({ winner: 'white', reason: 'resign', by: 'black', at: 1 });
  });

  it('abort only before both sides have moved', () => {
    expect(merge(seat('host', ['e2e4']), seat('guest', ['e2e4'], { end: { reason: 'abort', at: 1, t: 0 } })).result).toMatchObject({ reason: 'abort', winner: null });
    expect(merge(seat('host', ['e2e4', 'e7e5']), seat('guest', ['e2e4', 'e7e5'], { end: { reason: 'abort', at: 2, t: 0 } })).result).toBeUndefined();
  });

  it('a timeout claim is void when the flagged side’s move shows up', () => {
    // white (host) claims black's flag at ply 3 (black to move)
    const claim = seat('host', ['e2e4', 'e7e5', 'g1f3'], { end: { reason: 'claim', at: 3, t: 0 } });
    expect(merge(claim, seat('guest', ['e2e4', 'e7e5'])).result).toEqual({ reason: 'timeout', winner: 'white', by: 'black', at: 3 });
    expect(merge(claim, seat('guest', ['e2e4', 'e7e5', 'g1f3', 'b8c6'])).result).toBeUndefined();
  });

  it('own flag: the other side wins', () => {
    const g = merge(seat('host', ['e2e4', 'e7e5'], { end: { reason: 'timeout', at: 2, t: 0 } }), seat('guest', ['e2e4', 'e7e5']));
    expect(g.result).toEqual({ winner: 'black', reason: 'timeout', by: 'white', at: 2 });
  });

  it('canMate: a lone king or king and one minor piece cannot mate', () => {
    expect(canMate(new Chess('4k3/8/8/8/8/8/8/4K1N1 w - - 0 1'), 'white')).toBe(false);
    expect(canMate(new Chess('4k3/8/8/8/8/8/8/4K1N1 w - - 0 1'), 'black')).toBe(false);
    expect(canMate(new Chess('4k3/8/8/8/8/8/8/3BK1N1 w - - 0 1'), 'white')).toBe(true);
    expect(canMate(new Chess('4k3/7p/8/8/8/8/8/4K3 w - - 0 1'), 'black')).toBe(true);
  });

  it('the earliest result wins (resign before a later claim)', () => {
    const host = seat('host', ['e2e4', 'e7e5', 'g1f3'], { end: { reason: 'claim', at: 3, t: 9 } });
    const guest = seat('guest', ['e2e4', 'e7e5'], { end: { reason: 'resign', at: 2, t: 5 } });
    expect(merge(host, guest).result).toMatchObject({ reason: 'resign', by: 'black', winner: 'white' });
  });

  it('a rematch offer stands only after the game', () => {
    const offer = { id: 'r1', type: 'rematch' as const, at: 1 };
    expect(merge(seat('host', ['e2e4'], { offer }), seat('guest', ['e2e4'])).offer).toBeUndefined();
    const over = merge(seat('host', ['e2e4'], { offer }), seat('guest', ['e2e4'], { end: { reason: 'resign', at: 1, t: 0 } }));
    expect(over.offer?.type).toBe('rematch');
  });
});

describe('clocks', () => {
  it('each side shows its own last report; the side to move runs from when this phone got the move', () => {
    const host = seat('host', []);
    host.moves = [
      { u: 'e2e4', l: 60_000, t: 0 },
      { u: 'e7e5', t: 0 },
      { u: 'g1f3', l: 55_000, t: 0 },
    ];
    const guest = seat('guest', []);
    guest.moves = [
      { u: 'e2e4', t: 0 },
      { u: 'e7e5', l: 60_000, t: 0 },
    ];
    const g = merge(host, guest);
    const c = liveClock(g, 100_000)!;
    expect(c).toMatchObject({ white: 55_000, black: 60_000, running: 'black', since: 100_000 });
    expect(clockLeft(c, 'black', 110_000)).toBe(50_000);
    expect(clockLeft(c, 'white', 110_000)).toBe(55_000);
  });

  it('the clocks start after both first moves', () => {
    const g = merge(seat('host', ['e2e4']), seat('guest', ['e2e4']));
    expect(liveClock(g, 0)?.running).toBeNull();
  });

  it('flag: the side to move at zero; the friend may claim after the grace', () => {
    const host = seat('host', []);
    host.moves = [
      { u: 'e2e4', l: 60_000, t: 0 },
      { u: 'e7e5', t: 0 },
    ];
    const guest = seat('guest', []);
    guest.moves = [
      { u: 'e2e4', t: 0 },
      { u: 'e7e5', l: 60_000, t: 0 },
    ];
    const g = merge(host, guest); // white to move, 60 s, running since 1000 on this phone
    expect(flagState(g, 'black', 60_000, 1000)).toEqual({ claimable: false });
    expect(flagState(g, 'black', 61_000, 1000)).toEqual({ flagged: 'white', claimable: false });
    expect(flagState(g, 'white', 61_000 + LIVE_GRACE, 1000)).toEqual({ flagged: 'white', claimable: false }); // not my own
    expect(flagState(g, 'black', 61_000 + LIVE_GRACE, 1000)).toEqual({ flagged: 'white', claimable: true });
  });

  it('daily: a deadline per move from the last move, from the start before any move', () => {
    const daily: FriendTC = { kind: 'daily', days: 2 };
    const su = setup(daily);
    expect(dailyDeadline(merge(seat('host', [], {}, su), seat('guest', [])))).toBe(1000 + 2 * DAY);
    const g = merge(seat('host', ['e2e4'], {}, su), seat('guest', ['e2e4']));
    expect(dailyDeadline(g)).toBe(1000 + 2 * DAY);
    const g2 = merge(seat('host', ['e2e4', 'e7e5'], {}, su), seat('guest', ['e2e4', 'e7e5']));
    expect(dailyDeadline(g2)).toBe(2000 + 2 * DAY); // black's move at t=2000
    expect(flagState(g2, 'black', 2000 + 2 * DAY, 0)).toEqual({ flagged: 'white', claimable: false });
    expect(flagState(g2, 'black', 2000 + 2 * DAY + 60_000, 0)).toEqual({ flagged: 'white', claimable: true });
  });

  it('a daily flag before both have moved is an abort', () => {
    const su = setup({ kind: 'daily', days: 1 });
    const g = merge(seat('host', ['e2e4'], {}, su), seat('guest', ['e2e4'], { end: { reason: 'timeout', at: 1, t: 0 } }));
    expect(g.result).toMatchObject({ reason: 'abort', winner: null, by: 'black' });
  });
});

describe('parseSeatState', () => {
  it('accepts a good state and refuses junk', () => {
    expect(parseSeatState(seat('host', ['e2e4']))).toBeTruthy();
    expect(parseSeatState({ v: 2 })).toBeUndefined();
    expect(parseSeatState({ ...seat('host', []), moves: [{ u: 'zz', t: 0 }] })).toBeUndefined();
    expect(parseSeatState({ ...seat('host', []), setup: { ...setup(), tc: { kind: 'daily', days: 5 } } })).toBeUndefined();
  });
});
