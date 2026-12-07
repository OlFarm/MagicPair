import { describe, expect, it } from 'vitest';
import { parseStored } from '../backup';
import {
  activeRoundTimer,
  adjustRoundTimer,
  formatClock,
  isTimerRunning,
  pauseRoundTimer,
  resetDraftClock,
  setRoundMinutes,
  startDraftClock,
  startRoundTimer,
  stopDraftClock,
  stopwatchElapsed,
  timerRemaining,
} from './timer';
import { createTournament, startNextRound, undoLastRound } from './tournament';
import { seededRng } from './util';

const MIN = 60_000;
const players = Array.from({ length: 4 }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
const draft = () => createTournament({ name: 'Д', format: 'draft', players, totalRounds: 3 }, seededRng(1));

describe('таймеры', () => {
  it('секундомер драфта копит время между паузами', () => {
    let t = startDraftClock(draft(), 1000);
    expect(stopwatchElapsed(t.draftClock, 61_000)).toBe(60_000);
    t = stopDraftClock(t, 61_000);
    expect(stopwatchElapsed(t.draftClock, 999_999)).toBe(60_000);
    t = startDraftClock(t, 100_000);
    t = stopDraftClock(t, 130_000);
    expect(t.draftClock).toEqual({ startedAt: null, elapsedMs: 90_000 });
    expect(resetDraftClock(t).draftClock).toBeUndefined();
  });

  it('таймер раунда: старт, пауза, продолжение, дополнительное время', () => {
    let t = setRoundMinutes(startNextRound(draft(), seededRng(2)), 50);
    expect(activeRoundTimer(t)).toBeNull();
    expect(timerRemaining(t, 0)).toBe(50 * MIN);

    t = startRoundTimer(t, 0);
    expect(isTimerRunning(t)).toBe(true);
    expect(timerRemaining(t, 10 * MIN)).toBe(40 * MIN);

    t = pauseRoundTimer(t, 10 * MIN);
    expect(timerRemaining(t, 99 * MIN)).toBe(40 * MIN);

    t = startRoundTimer(t, 100 * MIN);
    t = adjustRoundTimer(t, 5);
    expect(timerRemaining(t, 100 * MIN)).toBe(45 * MIN);
    expect(timerRemaining(t, 150 * MIN)).toBe(-5 * MIN);
  });

  it('таймер переживает перезагрузку: читается из сохранённого JSON', () => {
    const t = startRoundTimer(startDraftClock(startNextRound(draft(), seededRng(3)), 0), 0);
    const restored = parseStored(JSON.stringify({ roster: players, tournaments: [t] }))!.tournaments[0];
    expect(timerRemaining(restored, 20 * MIN)).toBe(30 * MIN);
    expect(stopwatchElapsed(restored.draftClock, 20 * MIN)).toBe(20 * MIN);
  });

  it('в новом раунде таймер начинается заново, после отмены раунда старый не оживает', () => {
    let t = startRoundTimer(startNextRound(draft(), seededRng(4)), 0);
    t = startNextRound(t, seededRng(5));
    expect(activeRoundTimer(t)).toBeNull();
    t = startRoundTimer(t, 0);
    t = undoLastRound(t);
    expect(activeRoundTimer(t)).toBeNull();
    t = startNextRound(t, seededRng(6));
    expect(activeRoundTimer(t)).toBeNull();
  });

  it('длительность раунда ограничена', () => {
    expect(setRoundMinutes(draft(), 0).roundMinutes).toBe(5);
    expect(setRoundMinutes(draft(), 999).roundMinutes).toBe(180);
  });

  it('формат времени', () => {
    expect(formatClock(50 * MIN, true)).toBe('50:00');
    expect(formatClock(500, true)).toBe('0:01');
    expect(formatClock(-61_000, true)).toBe('+1:01');
    expect(formatClock(3_723_000)).toBe('1:02:03');
  });

  it('повреждённый таймер не принимается за целые данные', () => {
    const bad = { ...draft(), roundTimer: { round: 1, endsAt: 'скоро' } };
    expect(parseStored(JSON.stringify({ roster: [], tournaments: [bad] }))).toBeNull();
  });
});
