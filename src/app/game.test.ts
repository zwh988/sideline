import { describe, expect, it } from 'vitest';
import { Game, hasMatingMaterial } from './game';

describe('hasMatingMaterial', () => {
  it('a lone king, or king and one minor against a bare king, cannot mate', () => {
    expect(hasMatingMaterial('8/8/4k3/8/8/4K3/8/8 w - - 0 1', 'white')).toBe(false);
    expect(hasMatingMaterial('8/8/4k3/8/8/4K3/4N3/8 w - - 0 1', 'white')).toBe(false);
    expect(hasMatingMaterial('8/8/4k3/8/8/4K3/4B3/8 w - - 0 1', 'white')).toBe(false);
  });

  it('a pawn, a rook, or a minor against pieces can', () => {
    expect(hasMatingMaterial('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', 'white')).toBe(true);
    expect(hasMatingMaterial('8/8/4k3/8/8/4K3/4R3/8 w - - 0 1', 'white')).toBe(true);
    expect(hasMatingMaterial('8/8/4k3/4p3/8/4K3/4N3/8 w - - 0 1', 'white')).toBe(true);
    expect(hasMatingMaterial('8/8/4k3/4q3/8/4K3/8/8 w - - 0 1', 'black')).toBe(true);
  });
});

describe('Game.end', () => {
  it('a result off the board wins over the position and a takeback clears it', () => {
    const g = new Game('white');
    g.play('e2e4');
    g.end('black', 'time');
    expect(g.result).toEqual({ over: true, winner: 'black', reason: 'time' });
    g.takeback();
    expect(g.result.over).toBe(false);
  });

  it('does not overwrite a result on the board', () => {
    const g = new Game('white');
    for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) g.play(m);
    g.end('white', 'time');
    expect(g.result).toMatchObject({ winner: 'black', reason: 'checkmate' });
  });
});
