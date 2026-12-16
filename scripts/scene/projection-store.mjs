/**
 * Persistência das projeções de quadro em `scene.flags["alem-do-veu"].projections`.
 * Usa atualizações por chave e `ForcedDeletion` do V14.
 */
import { MODULE_ID } from "../constants.mjs";
import { clampOpacity, MIN_PROJECTION_SIZE, normalizeProjection } from "./projection-math.mjs";
import { roundCoord } from "../data/board-ops.mjs";
import { clampZoom } from "../render/viewport.mjs";

const del = () => foundry.data.operators.ForcedDeletion.create();

function ensureGM() {
  if (!game.user.isGM) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.GMOnly", { localize: true });
    return false;
  }
  return true;
}

/** Lista todas as projeções configuradas na cena (normalizadas). */
export function listProjections(scene) {
  const raw = scene?.flags?.[MODULE_ID]?.projections;
  if (!raw || typeof raw !== "object") return [];
  return Object.entries(raw)
    .filter(([, v]) => v && typeof v === "object" && typeof v.boardUuid === "string" && v.boardUuid)
    .map(([id, v]) => ({ id, ...normalizeProjection(v) }));
}

/** Adiciona uma nova projeção de quadro na cena e devolve `{ id, projection }`. */
export async function addProjection(scene, data) {
  if (!ensureGM() || !scene) return null;
  const projection = normalizeProjection(data);
  if (!projection.boardUuid) return null;
  const id = foundry.utils.randomID();
  await scene.update({ [`flags.${MODULE_ID}.projections.${id}`]: projection });
  return { id, projection };
}

/** Atualiza posição, tamanho, opacidade ou vista interna de uma projeção na cena. */
export async function updateProjection(scene, id, patch = {}) {
  if (!ensureGM() || !scene) return false;
  if (!scene.flags?.[MODULE_ID]?.projections?.[id]) return false;
  const base = `flags.${MODULE_ID}.projections.${id}`;
  const update = {};
  if ("x" in patch) update[`${base}.x`] = roundCoord(Number(patch.x));
  if ("y" in patch) update[`${base}.y`] = roundCoord(Number(patch.y));
  if ("width" in patch) update[`${base}.width`] = Math.max(MIN_PROJECTION_SIZE.width, roundCoord(Number(patch.width)));
  if ("height" in patch) update[`${base}.height`] = Math.max(MIN_PROJECTION_SIZE.height, roundCoord(Number(patch.height)));
  if ("opacity" in patch) update[`${base}.opacity`] = clampOpacity(patch.opacity);
  if ("viewX" in patch && Number.isFinite(Number(patch.viewX))) update[`${base}.viewX`] = Number(patch.viewX);
  if ("viewY" in patch && Number.isFinite(Number(patch.viewY))) update[`${base}.viewY`] = Number(patch.viewY);
  if ("viewZoom" in patch) update[`${base}.viewZoom`] = clampZoom(Number(patch.viewZoom));
  if (!Object.keys(update).length) return false;
  await scene.update(update);
  return true;
}

/** Remove uma projeção da cena usando `ForcedDeletion`. */
export async function removeProjection(scene, id) {
  if (!ensureGM() || !scene) return false;
  if (!scene.flags?.[MODULE_ID]?.projections?.[id]) return false;
  await scene.update({ [`flags.${MODULE_ID}.projections.${id}`]: del() });
  return true;
}
