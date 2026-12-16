/**
 * Matemática da vista do quadro (pan e zoom). Funções puras, testadas no Node.
 *
 * A vista é { x, y, zoom }: o ponto (0, 0) do quadro aparece na tela em (x, y),
 * e uma unidade do quadro mede `zoom` pixels.
 */
export const ZOOM_MIN = 0.15;
export const ZOOM_MAX = 3;

export function clampZoom(zoom) {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}

export function screenToWorld(view, sx, sy) {
  return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
}

export function worldToScreen(view, wx, wy) {
  return { x: wx * view.zoom + view.x, y: wy * view.zoom + view.y };
}

/** Aplica um fator de zoom mantendo parado o ponto da tela (sx, sy). */
export function zoomAt(view, sx, sy, factor) {
  const zoom = clampZoom(view.zoom * factor);
  const w = screenToWorld(view, sx, sy);
  return { zoom, x: sx - w.x * zoom, y: sy - w.y * zoom };
}

/** Fator de zoom de um evento de roda (deltaMode 0 = pixels, 1 = linhas, 2 = páginas). */
export function wheelFactor(deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  // Limita o passo para trackpads e rodas "rápidas" não pularem demais.
  const step = Math.max(-240, Math.min(240, px));
  return Math.exp(-step * 0.0015);
}

import { cardMetricsOf } from "../constants.mjs";

/**
 * Retângulo que contém todos os cartões (usa a medida de cada `node.kind` ou um `size` fixo).
 * @param {Iterable<{x:number,y:number,kind?:string}>} nodes
 * @param {{width:number,height:number}|null} [size]
 * @returns {{x:number,y:number,width:number,height:number}|null}
 */
export function nodesBounds(nodes, size = null) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const m = size ?? cardMetricsOf(n.kind);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + m.width);
    maxY = Math.max(maxY, n.y + m.height);
  }
  if (minX === Infinity) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Vista que enquadra um retângulo do quadro numa área de tela, com margem.
 * Sem retângulo, centraliza a origem no zoom 100%.
 */
export function fitView(bounds, width, height, { padding = 60, maxZoom = 1 } = {}) {
  if (!bounds) return { x: width / 2, y: height / 2, zoom: 1 };
  const availW = Math.max(1, width - padding * 2);
  const availH = Math.max(1, height - padding * 2);
  const zoom = clampZoom(Math.min(maxZoom, availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height)));
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return { zoom, x: width / 2 - cx * zoom, y: height / 2 - cy * zoom };
}

/** Confere se um objeto é uma vista válida (para dados lidos do localStorage). */
export function isView(v) {
  return !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.zoom) && v.zoom > 0;
}

/**
 * Escala CSS externa aplicada sobre o palco (1 numa janela comum; igual ao zoom da cena quando projetado).
 * Necessária para converter pixels de tela em pixels locais do palco durante arrasto e drop.
 */
export function stageScaleOf(rect, clientWidth, clientHeight) {
  const x = (clientWidth > 0 && rect?.width > 0) ? rect.width / clientWidth : 1;
  const y = (clientHeight > 0 && rect?.height > 0) ? rect.height / clientHeight : 1;
  return { x, y };
}
