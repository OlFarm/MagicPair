import { EN } from './i18n.en';

// Перевод интерфейса. Ключ — сама русская строка: код остаётся читаемым, а для русского
// языка словарь не нужен. Английский текст берётся из i18n.en.ts; если перевода нет — показываем русский.
// Модуль не знает про DOM и хранилище: выбор языка запоминает store.ts.

export type Lang = 'ru' | 'en';
export const LANGS: { value: Lang; label: string }[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
];

let lang: Lang = 'ru';
const listeners = new Set<() => void>();

export const getLang = () => lang;

export function setLang(next: Lang) {
  if (next === lang) return;
  lang = next;
  listeners.forEach((l) => l());
}

export function subscribeLang(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Подставляет значения вместо {имя}: tr('Раунд {n} из {m}', { n: 2, m: 5 }). */
export function tr(ru: string, vars?: Record<string, string | number>): string {
  const s = lang === 'en' ? (EN[ru] ?? ru) : ru;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/**
 * Склонение по числу. Формы передаются по-русски: ['игрок', 'игрока', 'игроков'];
 * для английского в словаре лежит ключ 'игрок|игрока|игроков' → 'player|players'.
 */
export function plural(n: number, forms: [string, string, string]): string {
  if (lang === 'en') {
    const en = EN[forms.join('|')];
    if (en) {
      const [one, many] = en.split('|');
      return Math.abs(n) === 1 ? one : many;
    }
  }
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/** Локаль для дат и сортировки имён. */
export const locale = () => (lang === 'en' ? 'en-GB' : 'ru-RU');
