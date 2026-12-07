// «Поделиться итогами»: текст для чата и картинка с таблицей. Всё собирается в браузере, без сети.
import type { Standing } from './engine/standings';
import type { Tournament } from './engine/types';
import { downloadFile, FORMAT_LABEL, playersLabel, plural } from './ui';

const record = (s: Standing) => `${s.wins}-${s.losses}-${s.draws}`;
const points = (n: number) => `${n} ${plural(n, ['очко', 'очка', 'очков'])}`;
const roundsLabel = (n: number) => `${n} ${plural(n, ['раунд', 'раунда', 'раундов'])}`;

function subtitle(t: Tournament) {
  return `${FORMAT_LABEL[t.format]} · ${playersLabel(t.players.length)} · ${roundsLabel(t.rounds.length)}${
    t.playoff ? ' + плей-офф' : ''
  }`;
}

/** Итоги турнира текстом — для мессенджера. */
export function resultsText(t: Tournament, standings: Standing[]): string {
  const lines = [t.name, subtitle(t)];
  if (t.finished && standings[0]) lines.push('', `Победитель: ${standings[0].name}`);
  lines.push('');
  for (const s of standings) lines.push(`${s.rank}. ${s.name} — ${points(s.points)} (${record(s)})${s.dropped ? ', дроп' : ''}`);
  lines.push('', 'Паринги — MagicPair');
  return lines.join('\n');
}

export type ShareOutcome = 'shared' | 'copied' | 'saved' | 'cancelled' | 'failed';

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export async function shareText(title: string, text: string): Promise<ShareOutcome> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** Картинка 1080 px шириной: подходит для чатов и сторис. */
export function drawResults(t: Tournament, standings: Standing[]): HTMLCanvasElement {
  const W = 1080;
  const ROW = 78;
  const TOP = t.finished && standings[0] ? 330 : 230;
  const H = TOP + standings.length * ROW + 110;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const font = (size: number, weight = 500) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const fit = (text: string, max: number) => {
    let s = text;
    while (s.length > 1 && g.measureText(s).width > max) s = s.slice(0, -1);
    return s === text ? s : `${s.trimEnd()}…`;
  };

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1b1535');
  bg.addColorStop(1, '#0d0b1a');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.textBaseline = 'middle';
  g.fillStyle = '#f2c14e';
  g.font = font(56, 800);
  g.fillText(fit(t.name, W - 120), 60, 100);
  g.fillStyle = '#a69fc0';
  g.font = font(32);
  g.fillText(subtitle(t), 60, 160);

  if (t.finished && standings[0]) {
    g.fillStyle = 'rgba(242, 193, 78, 0.14)';
    g.beginPath();
    g.roundRect(60, 210, W - 120, 84, 22);
    g.fill();
    g.fillStyle = '#f3effc';
    g.font = font(40, 750);
    g.fillText(fit(`Победитель: ${standings[0].name}`, W - 180), 90, 252);
  }

  g.font = font(26, 600);
  g.fillStyle = '#a69fc0';
  g.textAlign = 'right';
  g.fillText('ОЧКИ', W - 230, TOP - 10);
  g.fillText('В-П-Н', W - 60, TOP - 10);

  standings.forEach((s, i) => {
    const y = TOP + 30 + i * ROW;
    if (i % 2 === 0) {
      g.fillStyle = 'rgba(255, 255, 255, 0.05)';
      g.fillRect(40, y - ROW / 2, W - 80, ROW);
    }
    g.textAlign = 'right';
    g.font = font(34, 700);
    g.fillStyle = s.rank === 1 ? '#f2c14e' : '#a69fc0';
    g.fillText(String(s.rank), 120, y);
    g.textAlign = 'left';
    g.fillStyle = s.dropped ? '#7d769a' : '#f3effc';
    g.font = font(36, 600);
    g.fillText(fit(s.name, W - 520), 150, y);
    g.textAlign = 'right';
    g.font = font(36, 800);
    g.fillStyle = '#f3effc';
    g.fillText(String(s.points), W - 230, y);
    g.font = font(32);
    g.fillStyle = '#a69fc0';
    g.fillText(record(s), W - 60, y);
  });

  g.textAlign = 'left';
  g.font = font(26);
  g.fillStyle = '#7d769a';
  g.fillText('Паринги — MagicPair', 60, H - 50);
  return c;
}

export async function shareImage(t: Tournament, standings: Standing[]): Promise<ShareOutcome> {
  const canvas = drawResults(t, standings);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return 'failed';
  const name = `magicpair-${t.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'itogi'}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: t.name });
      return 'shared';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
    }
  }
  downloadFile(name, blob);
  return 'saved';
}
