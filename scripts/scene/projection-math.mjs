/**
 * Matemática pura das projeções de quadro na cena (sem globais do Foundry, testada no Node).
 */
import { POLAROID } from "../constants.mjs";
import { roundCoord } from "../data/board-ops.mjs";
import { clampZoom, fitView, nodesBounds } from "../render/viewport.mjs";

export const MIN_PROJECTION_SIZE = Object.freeze({ width: 420, height: 300 });
export const DEFAULT_PROJECTION_SIZE = Object.freeze({ width: 1200, height: 800 });

export function clampOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.96;
  return Math.round(Math.max(0.25, Math.min(1, n)) * 100) / 100;
}

export function normalizeProjection(raw = {}) {
  const width = Math.max(MIN_PROJECTION_SIZE.width, roundCoord(Number(raw.width ?? DEFAULT_PROJECTION_SIZE.width)));
  const height = Math.max(MIN_PROJECTION_SIZE.height, roundCoord(Number(raw.height ?? DEFAULT_PROJECTION_SIZE.height)));
  return {
    boardUuid: typeof raw.boardUuid === "string" ? raw.boardUuid : "",
    x: roundCoord(Number(raw.x ?? 0)),
    y: roundCoord(Number(raw.y ?? 0)),
    width,
    height,
    opacity: clampOpacity(raw.opacity),
    viewX: Number.isFinite(Number(raw.viewX)) ? Number(raw.viewX) : width / 2,
    viewY: Number.isFinite(Number(raw.viewY)) ? Number(raw.viewY) : height / 2,
    viewZoom: clampZoom(Number(raw.viewZoom ?? 1))
  };
}

/** Converte a matriz de transformação do palco PIXI (`canvas.stage.worldTransform`) em `matrix(...)` CSS. */
export function worldTransformToCss(wt) {
  if (!wt) return "matrix(1, 0, 0, 1, 0, 0)";
  const a = round4(wt.a ?? 1);
  const b = round4(wt.b ?? 0);
  const c = round4(wt.c ?? 0);
  const d = round4(wt.d ?? 1);
  const tx = round2(wt.tx ?? 0);
  const ty = round2(wt.ty ?? 0);
  return `matrix(${a}, ${b}, ${c}, ${d}, ${tx}, ${ty})`;
}

/** Retângulo inicial centralizado no ponto de vista atual da cena (ou no centro do retângulo da cena). */
export function defaultProjectionRect(sceneRect, pivot = null, size = DEFAULT_PROJECTION_SIZE) {
  const width = Math.max(MIN_PROJECTION_SIZE.width, roundCoord(size.width));
  const height = Math.max(MIN_PROJECTION_SIZE.height, roundCoord(size.height));
  const cx = Number.isFinite(pivot?.x)
    ? pivot.x
    : (sceneRect?.x ?? 0) + (sceneRect?.width ?? 2000) / 2;
  const cy = Number.isFinite(pivot?.y)
    ? pivot.y
    : (sceneRect?.y ?? 0) + (sceneRect?.height ?? 1400) / 2;
  return {
    x: roundCoord(cx - width / 2),
    y: roundCoord(cy - height / 2),
    width,
    height
  };
}

/** Calcula a vista interna (viewX, viewY, viewZoom) que enquadra todos os cartões dentro da moldura projetada. */
export function computeFrameBoardView(nodes, frameWidth, frameHeight, cardSize = POLAROID) {
  const list = Array.isArray(nodes) ? nodes : Object.values(nodes ?? {});
  const view = fitView(nodesBounds(list, cardSize), frameWidth, frameHeight, { padding: 52, maxZoom: 1 });
  return {
    viewX: round2(view.x),
    viewY: round2(view.y),
    viewZoom: round4(view.zoom)
  };
}

const round2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const round4 = n => Math.round((Number.isFinite(n) ? n : 0) * 10000) / 10000;
