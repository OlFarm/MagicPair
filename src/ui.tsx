import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isTimerRunning, timerRemaining } from './engine/timer';
import type { Format, Tournament } from './engine/types';

/** Пять цветов маны: по ним раскрашиваются аватары игроков. */
export const MANA = ['#f0e6c0', '#4aa3df', '#9a86c4', '#e5604a', '#45b07a'];

export const FORMAT_LABEL: Record<Format, string> = { draft: 'Драфт', commander: 'Commander' };

export function Avatar({ index, name, size = 36 }: { index: number; name: string; size?: number }) {
  return (
    <span
      className="avatar"
      style={{ background: MANA[index % MANA.length], width: size, height: size, fontSize: size * 0.44 }}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

export const playersLabel = (n: number) => `${n} ${plural(n, ['игрок', 'игрока', 'игроков'])}`;

/** «Топ-8» в драфте, «Финал на 4» в Commander; 0 — без плей-оффа. */
export const playoffLabel = (format: Format, n: number) =>
  n === 0 ? 'Без плей-оффа' : format === 'commander' ? `Финал на ${n}` : `Топ-${n}`;

export const pct = (x: number) => `${Math.round(x * 100)}%`;

export function TopBar({ title, sub, back = '#/' }: { title: string; sub?: ReactNode; back?: string }) {
  return (
    <header className="topbar">
      <a className="back" href={back} aria-label="Назад">
        ←
      </a>
      <div className="topbar-text">
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
    </header>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  step = 1,
  suffix,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  step?: number;
  suffix?: string;
}) {
  return (
    <div className="stepper" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} aria-label="Меньше">
        −
      </button>
      <span>
        {value}
        {suffix && <small> {suffix}</small>}
      </span>
      <button type="button" onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max} aria-label="Больше">
        +
      </button>
    </div>
  );
}

/** Выбор плей-оффа: «нет» и размеры, на которые хватает игроков. */
export function PlayoffPicker({
  format,
  options,
  value,
  onChange,
}: {
  format: Format;
  options: number[];
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <Segmented
      value={String(value)}
      options={[0, ...options].map((n) => ({ value: String(n), label: n === 0 ? 'Нет' : playoffLabel(format, n) }))}
      onChange={(v) => onChange(Number(v))}
    />
  );
}

/** Сохраняет текст или готовый файл на устройство. Работает без сети: файл собирается прямо в браузере. */
export function downloadFile(name: string, data: string | Blob) {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'application/json' }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Текущее время, которое обновляется раз в секунду, пока active. Для табло таймеров. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Не даёт экрану телефона погаснуть, пока active (если браузер это умеет). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((l) => (cancelled ? void l.release() : (lock = l)))
        .catch(() => {});
    };
    acquire();
    // Блокировка снимается, когда вкладку сворачивают: берём её снова при возвращении.
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}

/** Сигнал окончания времени: короткий писк (собирается в браузере, без файлов) и вибрация. */
export function alarm() {
  navigator.vibrate?.([400, 150, 400, 150, 400]);
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.3);
    });
    setTimeout(() => void ctx.close(), 1500);
  } catch {
    // звук недоступен — остаётся вибрация и красное табло
  }
}

/** «42 мин», «1 ч 05 мин» — для итоговой длительности. */
export function durationLabel(ms: number): string {
  const total = Math.round(ms / 60_000);
  if (total < 1) return 'меньше минуты';
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h} ч ${String(m).padStart(2, '0')} мин` : `${m} мин`;
}

/** iPhone/iPad (в том числе iPad, который притворяется Mac). */
export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Открыто как установленное приложение (с экрана «Домой»), а не во вкладке браузера. */
export function isInstalled(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** «сегодня», «вчера», «3 дня назад». */
export function daysAgoLabel(time: number, now = Date.now()): string {
  const n = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
  if (n <= 0) return 'сегодня';
  if (n === 1) return 'вчера';
  return `${n} ${plural(n, ['день', 'дня', 'дней'])} назад`;
}

/**
 * Сигнал, когда время раунда вышло. Вешается на экран целиком (турнир, счётчик жизней из турнира),
 * чтобы писк не зависел от того, какая вкладка открыта. Срабатывает только в момент, когда время
 * кончилось у нас на глазах, а не при каждом открытии экрана.
 */
function useRoundAlarm(t: Tournament | undefined) {
  const running = !!t && !t.finished && !t.playoff && isTimerRunning(t);
  const now = useNow(running);
  const left = t && running ? timerRemaining(t, now) : null;
  const prev = useRef(left);
  useEffect(() => {
    if (left !== null && prev.current !== null && prev.current > 0 && left <= 0) alarm();
    prev.current = left;
  }, [left]);
}

/** Невидимый компонент с сигналом таймера: раз в четверть секунды перерисовывается только он, а не весь экран. */
export function RoundAlarm({ t }: { t: Tournament | undefined }) {
  useRoundAlarm(t);
  return null;
}
