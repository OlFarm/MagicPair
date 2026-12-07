import { describe, expect, it } from 'vitest';
import { changeLife, newLifeGame, renameLifePlayer, resetLife, rollDie } from './life';
import { seededRng } from './util';

describe('счётчик жизней и кубики', () => {
  it('новая партия, изменение и сброс жизни', () => {
    let g = newLifeGame(4, 40);
    expect(g.players.map((p) => p.life)).toEqual([40, 40, 40, 40]);
    g = changeLife(changeLife(g, 1, -7), 1, 2);
    g = renameLifePlayer(g, 0, 'Саша');
    expect(g.players[1].life).toBe(35);
    expect(g.players[0]).toEqual({ name: 'Саша', life: 40 });
    expect(resetLife(g).players.map((p) => p.life)).toEqual([40, 40, 40, 40]);
    expect(resetLife(g).players[0].name).toBe('Саша');
  });

  it('число игроков ограничено от 2 до 6', () => {
    expect(newLifeGame(1, 20).players).toHaveLength(2);
    expect(newLifeGame(9, 20).players).toHaveLength(6);
  });

  it('кубик выдаёт все грани и не выходит за них', () => {
    for (const sides of [2, 6, 20]) {
      const rng = seededRng(sides);
      const seen = new Set<number>();
      for (let i = 0; i < 2000; i++) {
        const v = rollDie(sides, rng);
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(sides);
        seen.add(v);
      }
      expect(seen.size).toBe(sides);
    }
  });
});
