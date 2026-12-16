/**
 * Escrita no documento JournalEntryPage ("alem-do-veu.board").
 * Toda alteração usa caminhos por chave (`system.nodes.<id>...`) e `ForcedDeletion` do V14
 * para evitar que dois jogadores editando ao mesmo tempo apaguem o trabalho um do outro.
 */
import { BOARD_THEMES, DEFAULT_PIN, STRING_DASHES } from "../constants.mjs";
import {
  clampRotation, findConnectedLinkIds, findExistingLink, randomRotation, roundCoord, sortedLegendEntries
} from "./board-ops.mjs";

const del = () => foundry.data.operators.ForcedDeletion.create();

function ensureEditable(page) {
  if (!page?.isOwner) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.ReadOnlyBoard", { localize: true });
    return false;
  }
  return true;
}

/** Cria uma nova polaroid no quadro e devolve { id, node }. */
export async function addPolaroid(page, {
  x = 0, y = 0, img = null, caption = "", uuid = null, pin = DEFAULT_PIN, rotation = null
} = {}) {
  if (!ensureEditable(page)) return null;
  const id = foundry.utils.randomID();
  const node = {
    kind: "polaroid",
    x: roundCoord(x),
    y: roundCoord(y),
    rotation: rotation == null ? randomRotation() : clampRotation(rotation),
    img: img || null,
    caption: String(caption ?? "").trim(),
    uuid: uuid || null,
    pin: String(pin || DEFAULT_PIN),
    author: game.user.id,
    createdAt: Date.now()
  };
  await page.update({ [`system.nodes.${id}`]: node });
  return { id, node };
}

/** Move um cartão para (x, y) sem sobrescrever outros campos do cartão. */
export async function moveNode(page, id, x, y) {
  if (!ensureEditable(page)) return false;
  if (!(id in page.system.nodes)) return false;
  await page.update({
    [`system.nodes.${id}.x`]: roundCoord(x),
    [`system.nodes.${id}.y`]: roundCoord(y)
  });
  return true;
}

/** Atualiza campos específicos de uma polaroid. */
export async function updateNode(page, id, patch = {}) {
  if (!ensureEditable(page)) return false;
  if (!(id in page.system.nodes)) return false;
  const update = {};
  if ("img" in patch) update[`system.nodes.${id}.img`] = patch.img || null;
  if ("caption" in patch) update[`system.nodes.${id}.caption`] = String(patch.caption ?? "").trim();
  if ("pin" in patch) update[`system.nodes.${id}.pin`] = String(patch.pin || DEFAULT_PIN);
  if ("rotation" in patch) update[`system.nodes.${id}.rotation`] = clampRotation(Number(patch.rotation));
  if ("uuid" in patch) update[`system.nodes.${id}.uuid`] = patch.uuid || null;
  if ("x" in patch) update[`system.nodes.${id}.x`] = roundCoord(patch.x);
  if ("y" in patch) update[`system.nodes.${id}.y`] = roundCoord(patch.y);
  if (!Object.keys(update).length) return false;
  await page.update(update);
  return true;
}

/** Remove um cartão e todos os fios presos a ele numa única gravação. */
export async function deleteNode(page, id) {
  if (!ensureEditable(page)) return false;
  if (!(id in page.system.nodes)) return false;
  const update = { [`system.nodes.${id}`]: del() };
  for (const linkId of findConnectedLinkIds(page.system.links, id)) {
    update[`system.links.${linkId}`] = del();
  }
  await page.update(update);
  return true;
}

/** Liga dois cartões com um fio (se já existir fio entre o mesmo par, atualiza o tipo dele). */
export async function addLink(page, { from, to, type, label = "" }) {
  if (!ensureEditable(page)) return null;
  if (!from || !to || from === to) return null;
  if (!(from in page.system.nodes) || !(to in page.system.nodes)) return null;

  const fallbackType = sortedLegendEntries(page.system.legend)[0]?.[0] ?? "confirmed";
  const resolvedType = (type && type in page.system.legend) ? type : fallbackType;

  const existing = findExistingLink(page.system.links, from, to);
  if (existing) {
    const [existingId] = existing;
    const patch = { [`system.links.${existingId}.type`]: resolvedType };
    if (label) patch[`system.links.${existingId}.label`] = String(label).trim();
    await page.update(patch);
    return { id: existingId, updated: true };
  }

  const id = foundry.utils.randomID();
  const link = {
    from,
    to,
    type: resolvedType,
    label: String(label ?? "").trim(),
    author: game.user.id
  };
  await page.update({ [`system.links.${id}`]: link });
  return { id, link, updated: false };
}

/** Atualiza tipo e/ou rótulo de um fio. */
export async function updateLink(page, id, patch = {}) {
  if (!ensureEditable(page)) return false;
  if (!(id in page.system.links)) return false;
  const update = {};
  if ("type" in patch && patch.type in page.system.legend) {
    update[`system.links.${id}.type`] = patch.type;
  }
  if ("label" in patch) {
    update[`system.links.${id}.label`] = String(patch.label ?? "").trim();
  }
  if (!Object.keys(update).length) return false;
  await page.update(update);
  return true;
}

/** Remove um fio do quadro. */
export async function deleteLink(page, id) {
  if (!ensureEditable(page)) return false;
  if (!(id in page.system.links)) return false;
  await page.update({ [`system.links.${id}`]: del() });
  return true;
}

/**
 * Grava a legenda inteira (adiciona/atualiza entradas e exclui as removidas com ForcedDeletion).
 * Garante ao menos uma entrada na legenda.
 * @param {JournalEntryPage} page
 * @param {Array<{ key: string, label: string, color: string, dash: string }>} entries
 */
export async function saveLegend(page, entries) {
  if (!ensureEditable(page)) return false;
  if (!Array.isArray(entries) || entries.length === 0) return false;
  const update = {};
  const kept = new Set();
  entries.forEach((entry, index) => {
    const key = String(entry.key ?? "").trim();
    if (!key) return;
    kept.add(key);
    update[`system.legend.${key}`] = {
      label: String(entry.label ?? "").trim(),
      color: String(entry.color || "#b3121b"),
      dash: STRING_DASHES.includes(entry.dash) ? entry.dash : "solid",
      sort: index
    };
  });
  if (!kept.size) return false;
  for (const oldKey of Object.keys(page.system.legend)) {
    if (!kept.has(oldKey)) update[`system.legend.${oldKey}`] = del();
  }
  await page.update(update);
  return true;
}

/** Troca o tema visual do quadro ("cork" | "kult"). */
export async function setTheme(page, theme) {
  if (!ensureEditable(page)) return false;
  if (!BOARD_THEMES.includes(theme)) return false;
  await page.update({ "system.theme": theme });
  return true;
}
