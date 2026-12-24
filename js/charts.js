// Gráfico SVG de horas de sueño, ansiedad y clonazepam por día, sin librerías.
import { sleepHours, anxietyValue, clonazepamMg, parseDate, formatHours, formatNumber } from './logic.js';

export const SERIES = [
  { key: 'hours', label: 'Sueño (horas)', get: sleepHours, fmt: formatHours },
  { key: 'anx', label: 'Ansiedad, promedio (0 a 10)', get: anxietyValue, fmt: (v) => formatNumber(v) },
  { key: 'mg', label: 'Clonazepam (mg)', get: clonazepamMg, fmt: (v) => (v == null ? '—' : `${formatNumber(v, 3)} mg`) },
];

export const shortDate = (s) => parseDate(s).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' });

export const legendHTML = () =>
  `<ul class="legend">${SERIES.map((s) => `<li><i class="key key-${s.key}"></i>${s.label}</li>`).join('')}</ul>`;

const niceMax = (v) => [0.5, 1, 2, 3, 4, 6, 8, 10, 15, 20].find((m) => v <= m) ?? Math.ceil(v / 10) * 10;

/**
 * dates: fechas consecutivas; byDate: Map fecha → entrada.
 * split: false = todo superpuesto (mg con escala propia a la derecha); true = un panel por dato.
 * Devuelve { svg, xs } donde xs es la posición horizontal de cada día.
 */
export function buildChart(dates, byDate, { width, split }) {
  const values = SERIES.map((s) => dates.map((d) => (byDate.has(d) ? s.get(byDate.get(d)) : null)));
  const [hours, anx, mg] = values;
  const left = 30, right = split ? 16 : 34;
  const plotW = width - left - right;
  const step = plotW / dates.length;
  const xs = dates.map((_, i) => left + step * (i + 0.5));
  const hMax = Math.max(10, Math.ceil(Math.max(0, ...hours.filter((v) => v != null)) / 2) * 2);
  const mgMax = niceMax(Math.max(0, ...mg.filter((v) => v != null)) || 1);
  const barW = Math.max(1.5, Math.min(18, step * 0.6));
  let out = '';

  const txt = (x, y, t, anchor = 'start', cls = 'tick') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${t}</text>`;

  const axis = (top, h, max, { side = 'left', grid = true } = {}) => {
    for (let i = 0; i <= 2; i++) {
      const y = top + h - (h * i) / 2;
      if (grid) out += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" class="${i ? 'grid' : 'base'}"/>`;
      const label = formatNumber((max * i) / 2, 2);
      out += side === 'left' ? txt(left - 6, y + 4, label, 'end') : txt(width - right + 6, y + 4, label);
    }
  };

  const bars = (top, h) => {
    mg.forEach((v, i) => {
      if (v == null || v === 0) return;
      const bh = Math.max(2, (h * v) / mgMax);
      const x = xs[i] - barW / 2, y = top + h - bh, r = Math.min(4, barW / 2, bh);
      out += `<path class="s-mg" d="M${x},${top + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${top + h}Z"/>`;
    });
  };

  // Los días sin dato cortan la línea: no se inventan valores intermedios.
  const line = (vals, top, h, max, key) => {
    let d = '', pen = false, marks = '';
    const dense = step < 7;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      const y = top + h - (h * v) / max;
      d += `${pen ? 'L' : 'M'}${xs[i]},${y}`;
      pen = true;
      const isolated = vals[i - 1] == null && vals[i + 1] == null;
      if (dense && !isolated) return;
      const r = dense ? 2.5 : 4;
      marks += key === 'anx'
        ? `<rect class="m-${key}" x="${xs[i] - r}" y="${y - r}" width="${r * 2}" height="${r * 2}"/>`
        : `<circle class="m-${key}" cx="${xs[i]}" cy="${y}" r="${r}"/>`;
    });
    out += `<path class="l-${key}" d="${d}"/>${marks}`;
  };

  let height;
  const top0 = 18;
  if (split) {
    const h = 90, gap = 30;
    const panels = [
      [hMax, (t) => line(hours, t, h, hMax, 'hours'), 'Horas de sueño'],
      [10, (t) => line(anx, t, h, 10, 'anx'), 'Ansiedad'],
      [mgMax, (t) => bars(t, h), 'Clonazepam (mg)'],
    ];
    panels.forEach(([max, draw, title], i) => {
      const t = top0 + i * (h + gap);
      out += txt(left, t - 8, title, 'start', 'title');
      axis(t, h, max);
      draw(t);
    });
    height = top0 + 3 * h + 2 * gap + 24;
  } else {
    const h = 220;
    out += txt(0, 10, 'h / ansiedad') + txt(width, 10, 'mg', 'end');
    axis(top0, h, hMax);
    axis(top0, h, mgMax, { side: 'right', grid: false });
    bars(top0, h);
    line(hours, top0, h, hMax, 'hours');
    line(anx, top0, h, hMax, 'anx');
    height = top0 + h + 24;
  }

  const every = Math.max(1, Math.ceil(44 / step));
  for (let i = dates.length - 1; i >= 0; i -= every) out += txt(xs[i], height - 8, shortDate(dates[i]), 'middle');

  out += `<line class="cursor" x1="0" x2="0" y1="${top0 - 6}" y2="${height - 24}" visibility="hidden"/>`;
  return {
    svg: `<svg class="chart" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Horas de sueño, ansiedad y clonazepam por día">${out}</svg>`,
    xs,
  };
}
