import type { ReactNode } from 'react';
import type { Format } from './engine/types';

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
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <div className="stepper" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="Меньше">
        −
      </button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="Больше">
        +
      </button>
    </div>
  );
}

/** Сохраняет текст файлом на устройство. Работает без сети: файл собирается прямо в браузере. */
export function downloadFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
