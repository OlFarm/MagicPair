import { describe, expect, it } from 'vitest';
import {
  addCounter,
  changeCounter,
  changeLife,
  changeStorm,
  changeTax,
  commanderDamage,
  cycleDayNight,
  inProgress,
  newLifeGame,
  parseLifeGame,
  playerOut,
  removeCounter,
  renamePlayer,
  resetLife,
  rollDie,
  toggleInitiative,
  toggleMonarch,
} from './life';
import { seededRng } from './util';

describe('счётчик жизней', () => {
  it('новая партия, изменение жизни, переименование и сброс', () => {
    let g = newLifeGame(4, 40);
    expect(g.players.map((p) => p.life)).toEqual([40, 40, 40, 40]);
    expect(inProgress(g)).toBe(false);
    g = changeLife(changeLife(g, 'p2', -7), 'p2', 2);
    g = renamePlayer(g, 'p1', '  Саша  ');
    expect(g.players[1].life).toBe(35);
    expect(g.players[0].name).toBe('Саша');
    expect(renamePlayer(g, 'p1', '   ').players[0].name).toBe('Саша');
    expect(inProgress(g)).toBe(true);
    const fresh = resetLife(g);
    expect(fresh.players.map((p) => p.life)).toEqual([40, 40, 40, 40]);
    expect(fresh.players[0].name).toBe('Саша');
    expect(inProgress(fresh)).toBe(false);
  });

  it('число игроков ограничено от 2 до 6', () => {
    expect(newLifeGame(1, 20).players).toHaveLength(2);
    expect(newLifeGame(9, 20).players).toHaveLength(6);
  });

  it('урон от командира снимается и с жизни, но не уходит ниже нуля', () => {
    let g = newLifeGame(3, 40);
    g = commanderDamage(g, 'p1', 'p3', 7);
    g = commanderDamage(g, 'p1', 'p3', 5);
    expect(g.players[0].cmdDamage.p3).toBe(12);
    expect(g.players[0].life).toBe(28);
    // Ошибочный тап назад возвращает жизнь
    g = commanderDamage(g, 'p1', 'p3', -2);
    expect(g.players[0].life).toBe(30);
    // Больше, чем было нанесено, вернуть нельзя
    g = commanderDamage(g, 'p1', 'p2', -3);
    expect(g.players[0].cmdDamage.p2).toBe(0);
    expect(g.players[0].life).toBe(30);
  });

  it('проигрыш: жизнь, яд и 21 урон от одного командира', () => {
    let g = newLifeGame(3, 40);
    expect(playerOut(g, g.players[0]).out).toBe(false);

    g = commanderDamage(g, 'p1', 'p2', 21);
    expect(g.players[0].life).toBe(19);
    expect(playerOut(g, g.players[0])).toEqual({ out: true, why: '21 урона от командира: Игрок 2' });

    // 20 + 20 от разных командиров — ещё в игре
    g = commanderDamage(commanderDamage(newLifeGame(3, 60), 'p1', 'p2', 20), 'p1', 'p3', 20);
    expect(playerOut(g, g.players[0]).out).toBe(false);

    g = addCounter(newLifeGame(2, 20), 'p1', 'poison');
    g = changeCounter(g, 'p1', 'poison', 10);
    expect(playerOut(g, g.players[0]).why).toBe('10 яда');

    g = changeLife(newLifeGame(2, 20), 'p2', -20);
    expect(playerOut(g, g.players[1]).out).toBe(true);
  });

  it('налог командира и каунтеры не уходят в минус', () => {
    let g = newLifeGame(2, 40);
    g = changeTax(changeTax(g, 'p1', 1), 'p1', -5);
    expect(g.players[0].tax).toBe(0);

    g = addCounter(g, 'p1', 'energy');
    g = addCounter(g, 'p1', 'energy'); // второй такой же не появляется
    g = addCounter(g, 'p1', 'custom', 'Билеты', 'c1');
    expect(g.players[0].counters.map((c) => c.id)).toEqual(['energy', 'c1']);
    g = changeCounter(g, 'p1', 'c1', 3);
    g = changeCounter(g, 'p1', 'energy', -1);
    expect(g.players[0].counters.map((c) => c.value)).toEqual([0, 3]);
    g = removeCounter(g, 'p1', 'energy');
    expect(g.players[0].counters).toEqual([{ id: 'c1', kind: 'custom', name: 'Билеты', value: 3 }]);
  });

  it('монарх и инициатива — у одного игрока, день и ночь, шторм', () => {
    let g = newLifeGame(4, 40);
    g = toggleMonarch(g, 'p1');
    g = toggleMonarch(g, 'p3');
    expect(g.monarch).toBe('p3');
    g = toggleMonarch(g, 'p3');
    expect(g.monarch).toBeNull();
    g = toggleInitiative(g, 'p2');
    expect(g.initiative).toBe('p2');
    expect(cycleDayNight(g).dayNight).toBe('day');
    expect(cycleDayNight(cycleDayNight(g)).dayNight).toBe('night');
    expect(changeStorm(changeStorm(g, 3), -5).storm).toBe(0);
  });

  it('сохранённая партия читается, старый формат переводится без потери счёта', () => {
    let g = addCounter(commanderDamage(newLifeGame(3, 40), 'p1', 'p2', 5), 'p2', 'poison');
    g = toggleMonarch(g, 'p3');
    expect(parseLifeGame(JSON.parse(JSON.stringify(g)))).toEqual(g);

    const old = { start: 20, players: [{ name: 'Аня', life: 13 }, { name: 'Боря', life: 20 }] };
    const migrated = parseLifeGame(old)!;
    expect(migrated.version).toBe(2);
    expect(migrated.players.map((p) => [p.id, p.name, p.life])).toEqual([
      ['p1', 'Аня', 13],
      ['p2', 'Боря', 20],
    ]);

    expect(parseLifeGame({ start: 20, players: [{ name: 'Один', life: 20 }] })).toBeNull();
    expect(parseLifeGame({ ...g, players: [{ id: 'p1' }, { id: 'p2' }] })).toBeNull();
    expect(parseLifeGame({ ...g, monarch: 'чужой' })!.monarch).toBeNull();
  });
});

describe('кубики', () => {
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
