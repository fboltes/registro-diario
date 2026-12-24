// Íconos de línea (24×24) dibujados a mano; heredan el color del texto.
const svg = (body) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  moon: svg('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.500 10.500Z"/>'),
  pill: svg('<rect x="2.500" y="8.500" width="19" height="7" rx="3.500" transform="rotate(-45 12 12)"/><path d="m9.500 9.500 5 5"/>'),
  pulse: svg('<path d="M3 12h4l2.500-6 5 12 2.500-6h4"/>'),
  list: svg('<path d="m3.500 6.500 1.500 1.500 3-3M3.500 16.500 5 18l3-3M12 7h9M12 17h9"/>'),
  pencil: svg('<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.500 6.500l4 4"/>'),
  done: svg('<path d="m5 12.500 4.500 4.500L19 7.500"/>'),
};
