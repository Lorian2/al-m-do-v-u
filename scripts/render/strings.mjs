/**
 * Geometria dos fios. Funções puras, testadas no Node.
 */
import { cardMetricsOf } from "../constants.mjs";

/** Ponto do alfinete de um cartão, em unidades do quadro. */
export function pinPoint(node) {
  const m = cardMetricsOf(node?.kind);
  return { x: node.x + m.pin.x, y: node.y + m.pin.y };
}

/**
 * Caminho SVG de um fio esticado entre dois alfinetes: uma curva quadrática que "cede"
 * um pouco para baixo, como um fio de verdade preso só nas pontas.
 */
export function stringPath(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const sag = Math.min(60, dist * 0.08);
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2 + sag;
  return `M ${r(a.x)} ${r(a.y)} Q ${r(cx)} ${r(cy)} ${r(b.x)} ${r(b.y)}`;
}

/** Ponto do meio da curva (t = 0,5), onde fica o rótulo do fio. */
export function stringMidpoint(a, b) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = Math.min(60, dist * 0.08);
  // Numa quadrática, o ponto em t=0,5 é (a + 2c + b) / 4.
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag / 2 };
}

/** Traço SVG (stroke-dasharray) de cada estilo da legenda. */
export function dashArray(dash) {
  switch (dash) {
    case "dashed": return "12 8";
    case "dotted": return "2 7";
    default: return "";
  }
}

const r = n => Math.round(n * 10) / 10;
