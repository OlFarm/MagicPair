import { afterEach, describe, expect, it } from 'vitest';
import { getLang, plural, setLang, tr } from './i18n';
import { EN } from './i18n.en';

// Исходники всех модулей текстом: Vite собирает их сам, без доступа к файловой системе.
const SOURCES = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.ts', '!./i18n*.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
/** Все строки, которые код передаёт в tr('…') и plural(n, ['…', '…', '…']). */
function usedKeys(): string[] {
  const keys = new Set<string>();
  for (const s of Object.values(SOURCES)) {
    for (const m of s.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]);
    for (const m of s.matchAll(/plural\(\w+, \['([^']*)', '([^']*)', '([^']*)'\]\)/g)) keys.add(`${m[1]}|${m[2]}|${m[3]}`);
  }
  return [...keys];
}

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('перевод', () => {
  afterEach(() => setLang('ru'));

  it('по умолчанию русский: ключ и есть текст', () => {
    expect(getLang()).toBe('ru');
    expect(tr('Раунд {n} из {m}', { n: 2, m: 5 })).toBe('Раунд 2 из 5');
  });

  it('английский подставляет перевод и значения', () => {
    setLang('en');
    expect(tr('Раунд {n} из {m}', { n: 2, m: 5 })).toBe('Round 2 of 5');
    expect(tr('строки нет в словаре')).toBe('строки нет в словаре');
  });

  it('склонения на обоих языках', () => {
    expect(plural(1, ['игрок', 'игрока', 'игроков'])).toBe('игрок');
    expect(plural(3, ['игрок', 'игрока', 'игроков'])).toBe('игрока');
    expect(plural(11, ['игрок', 'игрока', 'игроков'])).toBe('игроков');
    setLang('en');
    expect(plural(1, ['игрок', 'игрока', 'игроков'])).toBe('player');
    expect(plural(21, ['игрок', 'игрока', 'игроков'])).toBe('players');
  });

  it('у каждой строки интерфейса есть английский перевод с теми же подстановками', () => {
    const keys = usedKeys();
    expect(keys.length).toBeGreaterThan(200);
    const missing = keys.filter((k) => !(k in EN));
    expect(missing).toEqual([]);
    const broken = keys.filter((k) => !k.includes('|') && vars(k).join() !== vars(EN[k]).join());
    expect(broken).toEqual([]);
  });

  it('в английском нет кириллицы', () => {
    expect(Object.values(EN).filter((v) => /[А-Яа-яЁё]/.test(v))).toEqual([]);
  });
});
