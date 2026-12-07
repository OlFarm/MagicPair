import { DEFAULT_ROUND_MINUTES, ROUND_MINUTES_RANGE, type RoundTimer, type Stopwatch, type Tournament } from './types';

/**
 * Таймеры турнира. Чистые функции: текущее время приходит аргументом `now`,
 * а в турнире хранятся только отметки времени — поэтому таймер не сбивается
 * при перезагрузке страницы, сворачивании браузера или блокировке телефона.
 */

const MIN = 60_000;

// ---------- Секундомер драфта ----------

export function stopwatchElapsed(sw: Stopwatch | undefined, now: number): number {
  if (!sw) return 0;
  return sw.elapsedMs + (sw.startedAt === null ? 0 : Math.max(0, now - sw.startedAt));
}

export const isStopwatchRunning = (sw: Stopwatch | undefined) => !!sw && sw.startedAt !== null;

export function startDraftClock(t: Tournament, now: number): Tournament {
  if (isStopwatchRunning(t.draftClock)) return t;
  return { ...t, draftClock: { startedAt: now, elapsedMs: t.draftClock?.elapsedMs ?? 0 } };
}

export function stopDraftClock(t: Tournament, now: number): Tournament {
  if (!t.draftClock || t.draftClock.startedAt === null) return t;
  return { ...t, draftClock: { startedAt: null, elapsedMs: stopwatchElapsed(t.draftClock, now) } };
}

export function resetDraftClock(t: Tournament): Tournament {
  const { draftClock: _, ...rest } = t;
  return rest;
}

// ---------- Таймер раунда ----------

export function roundMinutes(t: Tournament): number {
  return t.roundMinutes ?? DEFAULT_ROUND_MINUTES[t.format];
}

export function setRoundMinutes(t: Tournament, minutes: number): Tournament {
  const { min, max } = ROUND_MINUTES_RANGE;
  return { ...t, roundMinutes: Math.min(max, Math.max(min, Math.round(minutes))) };
}

/** Номер раунда, к которому сейчас относится таймер: последний начатый. */
const currentRound = (t: Tournament) => t.rounds.length;

/** Таймер текущего раунда или null, если в этом раунде его ещё не запускали. */
export function activeRoundTimer(t: Tournament): RoundTimer | null {
  const rt = t.roundTimer;
  return rt && rt.round === currentRound(t) && currentRound(t) > 0 ? rt : null;
}

/** Оставшееся время в мс; отрицательное — раунд в дополнительном времени. */
export function timerRemaining(t: Tournament, now: number): number {
  const rt = activeRoundTimer(t);
  if (!rt) return roundMinutes(t) * MIN;
  return rt.endsAt === null ? rt.remainingMs : rt.endsAt - now;
}

export const isTimerRunning = (t: Tournament) => activeRoundTimer(t)?.endsAt != null;

export function startRoundTimer(t: Tournament, now: number): Tournament {
  if (currentRound(t) === 0 || t.finished) return t;
  const rt = activeRoundTimer(t);
  if (rt?.endsAt != null) return t; // уже идёт
  if (rt) return { ...t, roundTimer: { ...rt, endsAt: now + rt.remainingMs } }; // продолжить после паузы
  const durationMs = roundMinutes(t) * MIN;
  return { ...t, roundTimer: { round: currentRound(t), durationMs, endsAt: now + durationMs, remainingMs: durationMs } };
}

export function pauseRoundTimer(t: Tournament, now: number): Tournament {
  const rt = activeRoundTimer(t);
  if (!rt || rt.endsAt === null) return t;
  return { ...t, roundTimer: { ...rt, endsAt: null, remainingMs: rt.endsAt - now } };
}

export function resetRoundTimer(t: Tournament): Tournament {
  const { roundTimer: _, ...rest } = t;
  return rest;
}

/** Добавить (или убрать, если minutes < 0) время текущему таймеру. */
export function adjustRoundTimer(t: Tournament, minutes: number): Tournament {
  const rt = activeRoundTimer(t);
  if (!rt) return t;
  const d = minutes * MIN;
  return {
    ...t,
    roundTimer: {
      ...rt,
      durationMs: rt.durationMs + d,
      endsAt: rt.endsAt === null ? null : rt.endsAt + d,
      remainingMs: rt.remainingMs + d,
    },
  };
}

/** «49:05», «1:02:03»; отрицательное время — со знаком «+» (дополнительное время). */
export function formatClock(ms: number, countdown = false): string {
  const neg = ms < 0;
  // Обратный отсчёт округляем вверх (на табло «0:01» до последней секунды), секундомер — вниз.
  const total = countdown && !neg ? Math.ceil(ms / 1000) : Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const body = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  return neg ? `+${body}` : body;
}
