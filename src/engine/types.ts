export type Format = 'draft' | 'commander';

export interface Player {
  id: string;
  name: string;
  dropped: boolean;
}

/**
 * duel — матч 1 на 1, wins[i] — выигранные игры игрока playerIds[i];
 *        draws — сыгранные вничью игры (счёт 1-1-1), в старых данных поля нет.
 * pod  — стол на несколько игроков, winnerId === null означает ничью.
 * bye  — игрок без соперника, засчитывается как победа.
 */
export type Result =
  | { kind: 'duel'; wins: [number, number]; draws?: number }
  | { kind: 'pod'; winnerId: string | null }
  | { kind: 'bye' };

export interface Table {
  number: number;
  /** Для Commander порядок в массиве — это порядок хода. */
  playerIds: string[];
  result: Result | null;
}

export interface Round {
  number: number;
  tables: Table[];
}

export interface Scoring {
  win: number;
  draw: number;
  loss: number;
}

export interface Tournament {
  id: string;
  name: string;
  format: Format;
  createdAt: number;
  players: Player[];
  /** Порядок мест за драфтовым столом (id игроков по кругу). */
  seating: string[];
  totalRounds: number;
  rounds: Round[];
  scoring: Scoring;
  finished: boolean;
  /** Секундомер драфта: сколько длился драфт до начала первого раунда. Только для информации. */
  draftClock?: Stopwatch;
  /** Таймер текущего раунда. Хранится как отметки времени, поэтому переживает перезагрузку страницы. */
  roundTimer?: RoundTimer;
  /** Длительность раунда в минутах, которую выбрал организатор. */
  roundMinutes?: number;
  /** Размер плей-оффа, выбранный при создании (топ-N). Нет поля или 0 — без плей-оффа. */
  playoffSize?: number;
  /** Плей-офф после швейцарки. Появился позже: в старых данных поля нет. */
  playoff?: Playoff;
}

/**
 * Плей-офф на выбывание (драфт) или финальный стол (Commander).
 * seeds — участники в порядке посева (место в швейцарке), rounds — раунды плей-оффа с 1.
 */
export interface Playoff {
  seeds: string[];
  rounds: Round[];
}

/** Секундомер: идёт, пока startedAt не null; elapsedMs — время, накопленное до последней паузы. */
export interface Stopwatch {
  startedAt: number | null;
  elapsedMs: number;
}

/**
 * Обратный отсчёт раунда.
 * Идёт — endsAt задан (момент окончания); на паузе — endsAt === null, остаток в remainingMs.
 * round — номер раунда, к которому относится таймер: в новом раунде он начинается заново.
 */
export interface RoundTimer {
  round: number;
  durationMs: number;
  endsAt: number | null;
  remainingMs: number;
}

export const DEFAULT_ROUND_MINUTES: Record<Format, number> = { draft: 50, commander: 75 };
export const ROUND_MINUTES_RANGE = { min: 5, max: 180, step: 5 };

export const DEFAULT_SCORING: Record<Format, Scoring> = {
  draft: { win: 3, draw: 1, loss: 0 },
  commander: { win: 5, draw: 1, loss: 0 },
};

export const MIN_PLAYERS: Record<Format, number> = { draft: 2, commander: 3 };
