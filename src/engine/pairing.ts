import { pairKey } from './util';

/**
 * Раунд 1 драфта: игрок играет с сидящим напротив (место i против i + n/2).
 * При нечётном числе последний по рассадке получает бай.
 */
export function draftFirstRound(seating: string[]): string[][] {
  const half = Math.floor(seating.length / 2);
  const groups: string[][] = [];
  for (let i = 0; i < half; i++) groups.push([seating[i], seating[i + half]]);
  if (seating.length % 2 === 1) groups.push([seating[seating.length - 1]]);
  return groups;
}

const STEP_LIMIT = 200_000;

function pairUp(
  list: string[],
  played: Set<string>,
  budget: number,
  steps: { n: number },
): string[][] | null {
  if (list.length === 0) return [];
  if (++steps.n > STEP_LIMIT) return null;
  const [a, ...rest] = list;
  for (let i = 0; i < rest.length; i++) {
    const cost = played.has(pairKey(a, rest[i])) ? 1 : 0;
    if (cost > budget) continue;
    const sub = pairUp(
      rest.filter((_, j) => j !== i),
      played,
      budget - cost,
      steps,
    );
    if (sub) return [[a, rest[i]], ...sub];
  }
  return null;
}

/**
 * Швейцарка для матчей 1 на 1.
 * ranked — игроки от лидера к последнему. Соседи по таблице играют друг с другом,
 * повторные встречи допускаются только если иначе спарить нельзя.
 * При нечётном числе бай получает нижний игрок, у которого бая ещё не было.
 */
export function swissPairs(ranked: string[], played: Set<string>, hadBye: Set<string>): string[][] {
  const list = [...ranked];
  let bye: string | null = null;
  if (list.length % 2 === 1) {
    let idx = list.length - 1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (!hadBye.has(list[i])) {
        idx = i;
        break;
      }
    }
    bye = list.splice(idx, 1)[0];
  }

  let pairs: string[][] | null = null;
  for (let budget = 0; budget <= list.length / 2 && !pairs; budget++) {
    pairs = pairUp(list, played, budget, { n: 0 });
  }
  if (!pairs) {
    pairs = [];
    for (let i = 0; i < list.length; i += 2) pairs.push([list[i], list[i + 1]]);
  }
  return bye ? [...pairs, [bye]] : pairs;
}

/** Размеры столов Commander: по 4, остаток добирается столами по 3. */
export function podSizes(n: number): number[] {
  if (n <= 0) return [];
  if (n <= 5) return [n];
  const threes = (4 - (n % 4)) % 4;
  const fours = (n - 3 * threes) / 4;
  return [...Array(fours).fill(4), ...Array(threes).fill(3)];
}

export function chunkPods(ids: string[]): string[][] {
  const pods: string[][] = [];
  let at = 0;
  for (const size of podSizes(ids.length)) {
    pods.push(ids.slice(at, at + size));
    at += size;
  }
  return pods;
}

function podCost(pod: string[], points: Map<string, number>, played: Set<string>): number {
  let repeats = 0;
  for (let i = 0; i < pod.length; i++)
    for (let j = i + 1; j < pod.length; j++) if (played.has(pairKey(pod[i], pod[j]))) repeats++;
  const pts = pod.map((id) => points.get(id) ?? 0);
  return repeats * 100 + (Math.max(...pts) - Math.min(...pts));
}

/**
 * Столы Commander для раундов 2+.
 * Сначала игроки режутся на столы по порядку в таблице, затем обменами между столами
 * убираются повторные встречи (они штрафуются сильнее, чем разброс очков за столом).
 */
export function commanderPods(
  ranked: string[],
  points: Map<string, number>,
  played: Set<string>,
): string[][] {
  const pods = chunkPods(ranked);
  const cost = (p: string[]) => podCost(p, points, played);

  for (let pass = 0; pass < 20; pass++) {
    let improved = false;
    for (let i = 0; i < pods.length; i++) {
      for (let j = i + 1; j < pods.length; j++) {
        for (let a = 0; a < pods[i].length; a++) {
          for (let b = 0; b < pods[j].length; b++) {
            const before = cost(pods[i]) + cost(pods[j]);
            [pods[i][a], pods[j][b]] = [pods[j][b], pods[i][a]];
            if (cost(pods[i]) + cost(pods[j]) < before) improved = true;
            else [pods[i][a], pods[j][b]] = [pods[j][b], pods[i][a]];
          }
        }
      }
    }
    if (!improved) break;
  }
  return pods;
}
