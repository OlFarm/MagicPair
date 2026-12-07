// Переходы между экранами, которым нужно помнить, откуда пришли.

/** Счётчик жизней, открытый из турнира: из него можно вернуться к раунду. */
export const lifeHref = (tournamentId: string) => `#/life/${tournamentId}`;

/** Куда вернуться из счётчика жизней: к турниру, если пришли из него, иначе на главную. */
export function lifeBackHref(hash = location.hash): { href: string; label: string } {
  const id = hash.match(/^#\/life\/(.+)$/)?.[1];
  return id ? { href: `#/t/${id}`, label: '← К турниру' } : { href: '#/', label: '← На главную' };
}
