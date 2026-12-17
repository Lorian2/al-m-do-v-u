/**
 * Escrita no documento JournalEntryPage ("alem-do-veu.board") e na página de bastidores (ocultos).
 * Toda alteração usa caminhos por chave (`system.nodes.<id>...`) e `ForcedDeletion` do V14
 * para evitar que dois jogadores editando ao mesmo tempo apaguem o trabalho um do outro.
 */
import { BOARD_THEMES, BOARD_TYPE, DEFAULT_PIN, DEFAULT_ZONE_COLOR, MIN_ZONE_SIZE, NODE_KINDS, STRING_DASHES } from "../constants.mjs";
import {
  clampRotation, findConnectedLinkIds, findExistingLink, randomRotation, roundCoord, sortedLegendEntries
} from "./board-ops.mjs";
import { boardSocket } from "../net/socket.mjs";
import { playPin, playReveal, playString } from "../sound.mjs";

const del = () => foundry.data.operators.ForcedDeletion.create();
const { NONE } = CONST.DOCUMENT_OWNERSHIP_LEVELS;

function ensureEditable(page) {
  if (!page?.isOwner) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.ReadOnlyBoard", { localize: true });
    return false;
  }
  return true;
}

function ensureGM() {
  if (!game.user.isGM) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.GMOnly", { localize: true });
    return false;
  }
  return true;
}

/** Resolve a página de bastidores ligada a um quadro (síncrono; devolve null se não existir ou para jogadores). */
export function getBackstagePage(page) {
  if (!game.user.isGM) return null;
  const uuid = page?.system?.backstage;
  if (!uuid) return null;
  const doc = fromUuidSync(uuid);
  return doc?.type === BOARD_TYPE ? doc : null;
}

/** Garante que exista uma página de bastidores (só do Mestre) ligada ao quadro. */
export async function ensureBackstagePage(page) {
  if (!ensureGM() || !page?.parent) return null;
  const existing = getBackstagePage(page);
  if (existing) return existing;
  const [backstage] = await page.parent.createEmbeddedDocuments("JournalEntryPage", [{
    name: game.i18n.format("ALEM_DO_VEU.Backstage.AutoName", { board: page.name }),
    type: BOARD_TYPE,
    ownership: { default: NONE },
    system: { scope: "backstage", theme: page.system.theme }
  }]);
  await page.update({ "system.backstage": backstage.uuid });
  return backstage;
}

/** Encontra em qual página (pública ou bastidores) um cartão mora. */
export function resolveNodeTarget(page, id) {
  if (id in (page?.system?.nodes ?? {})) return { target: page, hidden: false, node: page.system.nodes[id] };
  const bs = getBackstagePage(page);
  if (bs && id in bs.system.nodes) return { target: bs, hidden: true, node: bs.system.nodes[id] };
  return null;
}

/** Encontra em qual página (pública ou bastidores) um fio mora. */
export function resolveLinkTarget(page, id) {
  if (id in (page?.system?.links ?? {})) return { target: page, hidden: false, link: page.system.links[id] };
  const bs = getBackstagePage(page);
  if (bs && id in bs.system.links) return { target: bs, hidden: true, link: bs.system.links[id] };
  return null;
}

function serializeNode(node) {
  return {
    kind: NODE_KINDS.includes(node.kind) ? node.kind : "polaroid",
    x: roundCoord(node.x),
    y: roundCoord(node.y),
    rotation: clampRotation(Number(node.rotation ?? 0)),
    img: node.img || null,
    caption: String(node.caption ?? "").trim(),
    body: String(node.body ?? "").trim(),
    color: node.color ? String(node.color) : null,
    uuid: node.uuid || null,
    pin: String(node.pin || DEFAULT_PIN),
    stamp: String(node.stamp ?? "").trim().slice(0, 32),
    locked: Boolean(node.locked),
    author: node.author || game.user.id,
    createdAt: Number(node.createdAt || Date.now())
  };
}

function serializeZone(zone) {
  return {
    x: roundCoord(zone.x),
    y: roundCoord(zone.y),
    width: Math.max(MIN_ZONE_SIZE.width, roundCoord(Number(zone.width ?? 420))),
    height: Math.max(MIN_ZONE_SIZE.height, roundCoord(Number(zone.height ?? 300))),
    label: String(zone.label ?? "").trim().slice(0, 80),
    color: String(zone.color || DEFAULT_ZONE_COLOR),
    locked: Boolean(zone.locked),
    author: zone.author || game.user.id
  };
}

function serializeLink(link) {
  return {
    from: link.from,
    to: link.to,
    type: link.type || "confirmed",
    label: String(link.label ?? "").trim(),
    author: link.author || game.user.id
  };
}

/* ---------------------------------------- */
/*  Cartões                                 */
/* ---------------------------------------- */

/** Cria um novo cartão (polaroid, post-it, recorte ou pergunta) no quadro ou nos bastidores. */
export async function addNode(page, {
  id = null, kind = "polaroid", x = 0, y = 0, img = null, caption = "", body = "", color = null,
  uuid = null, pin = DEFAULT_PIN, stamp = "", locked = false, rotation = null, hidden = false,
  author = null, silent = false
} = {}) {
  let target = page;
  if (hidden) {
    if (!ensureGM()) return null;
    target = await ensureBackstagePage(page);
    if (!target) return null;
  } else if (!ensureEditable(page)) {
    return null;
  }

  const nodeId = id || foundry.utils.randomID();
  const node = {
    kind: NODE_KINDS.includes(kind) ? kind : "polaroid",
    x: roundCoord(x),
    y: roundCoord(y),
    rotation: rotation == null ? randomRotation() : clampRotation(rotation),
    img: img || null,
    caption: String(caption ?? "").trim(),
    body: String(body ?? "").trim(),
    color: color ? String(color) : null,
    uuid: uuid || null,
    pin: String(pin || DEFAULT_PIN),
    stamp: String(stamp ?? "").trim().slice(0, 32),
    locked: Boolean(locked),
    author: author || game.user.id,
    createdAt: Date.now()
  };
  await target.update({ [`system.nodes.${nodeId}`]: node });
  if (!silent) playPin();
  return { id: nodeId, node, hidden: !!hidden };
}

/** Alias de compatibilidade: cria uma nova polaroid no quadro (ou nos bastidores). */
export async function addPolaroid(page, opts = {}) {
  return addNode(page, { ...opts, kind: "polaroid" });
}

/** Move um cartão para (x, y) sem sobrescrever outros campos (funciona para público ou bastidores). */
export async function moveNode(page, id, x, y) {
  return moveNodes(page, { [id]: { x, y } });
}

/** Move vários cartões em lote (ignora cartões travados a menos que `force: true`). */
export async function moveNodes(page, positions = {}, { force = false } = {}) {
  const pubUpdate = {};
  const bsUpdate = {};
  let bs = null;
  for (const [id, pos] of Object.entries(positions)) {
    const found = resolveNodeTarget(page, id);
    if (!found || !found.target.isOwner) continue;
    if (found.node.locked && !force) continue;
    const bag = found.hidden ? bsUpdate : pubUpdate;
    if (found.hidden) bs = found.target;
    bag[`system.nodes.${id}.x`] = roundCoord(pos.x);
    bag[`system.nodes.${id}.y`] = roundCoord(pos.y);
  }
  const pubHas = Object.keys(pubUpdate).length > 0;
  const bsHas = Object.keys(bsUpdate).length > 0;
  if (!pubHas && !bsHas) return false;
  if (pubHas) await page.update(pubUpdate);
  if (bsHas && bs) await bs.update(bsUpdate);
  return true;
}

/** Atualiza campos específicos de um cartão (público ou dos bastidores). */
export async function updateNode(page, id, patch = {}) {
  const found = resolveNodeTarget(page, id);
  if (!found) return false;
  if (!ensureEditable(found.target)) return false;
  const update = {};
  if ("kind" in patch && NODE_KINDS.includes(patch.kind)) update[`system.nodes.${id}.kind`] = patch.kind;
  if ("img" in patch) update[`system.nodes.${id}.img`] = patch.img || null;
  if ("caption" in patch) update[`system.nodes.${id}.caption`] = String(patch.caption ?? "").trim();
  if ("body" in patch) update[`system.nodes.${id}.body`] = String(patch.body ?? "").trim();
  if ("color" in patch) update[`system.nodes.${id}.color`] = patch.color ? String(patch.color) : null;
  if ("pin" in patch) update[`system.nodes.${id}.pin`] = String(patch.pin || DEFAULT_PIN);
  if ("stamp" in patch) update[`system.nodes.${id}.stamp`] = String(patch.stamp ?? "").trim().slice(0, 32);
  if ("locked" in patch) update[`system.nodes.${id}.locked`] = Boolean(patch.locked);
  if ("rotation" in patch) update[`system.nodes.${id}.rotation`] = clampRotation(Number(patch.rotation));
  if ("uuid" in patch) update[`system.nodes.${id}.uuid`] = patch.uuid || null;
  if ("x" in patch) update[`system.nodes.${id}.x`] = roundCoord(patch.x);
  if ("y" in patch) update[`system.nodes.${id}.y`] = roundCoord(patch.y);
  if (Object.keys(update).length) await found.target.update(update);

  if ("hidden" in patch && game.user.isGM && Boolean(patch.hidden) !== found.hidden) {
    if (patch.hidden) await hideNode(page, id);
    else await revealNode(page, id);
  }
  return true;
}

/** Remove um cartão e todos os fios presos a ele. */
export async function deleteNode(page, id, opts = {}) {
  return deleteNodes(page, [id], opts);
}

/** Remove vários cartões (e todos os fios presos a eles) em lote com `ForcedDeletion`. Ignora travados salvo `force: true`. */
export async function deleteNodes(page, ids = [], { force = false } = {}) {
  const list = [...new Set(ids)].filter(Boolean);
  if (!list.length) return false;
  const pubUpdate = {};
  const bsUpdate = {};
  const bs = getBackstagePage(page);

  for (const id of list) {
    const found = resolveNodeTarget(page, id);
    if (!found || !found.target.isOwner) continue;
    if (found.node.locked && !force) continue;
    if (found.hidden) {
      bsUpdate[`system.nodes.${id}`] = del();
      for (const lid of findConnectedLinkIds(found.target.system.links, id)) {
        bsUpdate[`system.links.${lid}`] = del();
      }
    } else {
      pubUpdate[`system.nodes.${id}`] = del();
      for (const lid of findConnectedLinkIds(page.system.links, id)) {
        pubUpdate[`system.links.${lid}`] = del();
      }
      if (bs) {
        for (const lid of findConnectedLinkIds(bs.system.links, id)) {
          bsUpdate[`system.links.${lid}`] = del();
        }
      }
    }
  }
  const pubHas = Object.keys(pubUpdate).length > 0;
  const bsHas = Object.keys(bsUpdate).length > 0;
  if (!pubHas && !bsHas) return false;
  if (pubHas) await page.update(pubUpdate);
  if (bsHas && bs) await bs.update(bsUpdate);
  return true;
}

/** Revela um cartão dos bastidores: move o cartão para o quadro público e o apaga dos bastidores. */
export async function revealNode(page, id) {
  if (!ensureGM()) return false;
  const bs = getBackstagePage(page);
  const node = bs?.system?.nodes?.[id];
  if (!node) return false;
  await page.update({ [`system.nodes.${id}`]: serializeNode(node) });
  await bs.update({ [`system.nodes.${id}`]: del() });
  playReveal();
  boardSocket.emitReveal(page.uuid, [id]);
  return true;
}

/** Oculta um cartão público: move o cartão e os fios públicos ligados a ele para os bastidores. */
export async function hideNode(page, id) {
  if (!ensureGM()) return false;
  const node = page?.system?.nodes?.[id];
  if (!node) return false;
  const bs = await ensureBackstagePage(page);
  if (!bs) return false;

  const bsUpdate = { [`system.nodes.${id}`]: serializeNode(node) };
  const pubUpdate = { [`system.nodes.${id}`]: del() };
  for (const linkId of findConnectedLinkIds(page.system.links, id)) {
    bsUpdate[`system.links.${linkId}`] = serializeLink(page.system.links[linkId]);
    pubUpdate[`system.links.${linkId}`] = del();
  }
  await bs.update(bsUpdate);
  await page.update(pubUpdate);
  return true;
}

/* ---------------------------------------- */
/*  Fios                                    */
/* ---------------------------------------- */

/** Captura cartões (e todos os fios ligados a eles, públicos ou bastidores) antes de excluir, para Undo. */
export function captureNodesSnapshot(page, ids = []) {
  const publicNodes = {};
  const publicLinks = {};
  const backstageNodes = {};
  const backstageLinks = {};
  const bs = getBackstagePage(page);

  for (const id of new Set(ids)) {
    const found = resolveNodeTarget(page, id);
    if (!found) continue;
    if (found.hidden) {
      backstageNodes[id] = serializeNode(found.node);
      for (const lid of findConnectedLinkIds(bs?.system?.links, id)) {
        backstageLinks[lid] = serializeLink(bs.system.links[lid]);
      }
    } else {
      publicNodes[id] = serializeNode(found.node);
      for (const lid of findConnectedLinkIds(page.system.links, id)) {
        publicLinks[lid] = serializeLink(page.system.links[lid]);
      }
      if (bs) {
        for (const lid of findConnectedLinkIds(bs.system.links, id)) {
          backstageLinks[lid] = serializeLink(bs.system.links[lid]);
        }
      }
    }
  }
  return { publicNodes, publicLinks, backstageNodes, backstageLinks };
}

/** Captura um único fio antes de excluir ou editar, para Undo. */
export function captureLinkSnapshot(page, id) {
  const found = resolveLinkTarget(page, id);
  if (!found) return null;
  return { id, hidden: found.hidden, link: serializeLink(found.link) };
}

/** Restaura um lote de cartões e fios previamente capturado (usado pelo Undo). */
export async function restoreSnapshot(page, {
  publicNodes = {}, publicLinks = {}, backstageNodes = {}, backstageLinks = {}
} = {}) {
  const pubUpdate = {};
  for (const [id, node] of Object.entries(publicNodes)) pubUpdate[`system.nodes.${id}`] = serializeNode(node);
  for (const [id, link] of Object.entries(publicLinks)) pubUpdate[`system.links.${id}`] = serializeLink(link);
  if (Object.keys(pubUpdate).length && ensureEditable(page)) {
    await page.update(pubUpdate);
  }

  const bsUpdate = {};
  for (const [id, node] of Object.entries(backstageNodes)) bsUpdate[`system.nodes.${id}`] = serializeNode(node);
  for (const [id, link] of Object.entries(backstageLinks)) bsUpdate[`system.links.${id}`] = serializeLink(link);
  if (Object.keys(bsUpdate).length && game.user.isGM) {
    const bs = await ensureBackstagePage(page);
    if (bs) await bs.update(bsUpdate);
  }
  return true;
}

/**
 * Liga dois cartões com um fio.
 * Se qualquer ponta estiver nos bastidores (ou `hidden: true`), o fio vai para os bastidores
 * para nunca vazar ou criar fios quebrados no quadro público.
 */
export async function addLink(page, { id = null, from, to, type, label = "", hidden = false, silent = false }) {
  if (!from || !to || from === to) return null;
  const fromFound = resolveNodeTarget(page, from);
  const toFound = resolveNodeTarget(page, to);
  if (!fromFound || !toFound) return null;

  const mustHide = Boolean(hidden) || fromFound.hidden || toFound.hidden;
  let target = page;
  if (mustHide) {
    if (!ensureGM()) return null;
    target = await ensureBackstagePage(page);
    if (!target) return null;
  } else if (!ensureEditable(page)) {
    return null;
  }

  const fallbackType = sortedLegendEntries(page.system.legend)[0]?.[0] ?? "confirmed";
  const resolvedType = (type && type in page.system.legend) ? type : fallbackType;

  // Evita duplicata entre o mesmo par na mesma camada
  const existing = findExistingLink(target.system.links, from, to);
  if (existing) {
    const [existingId, prevLink] = existing;
    const prev = serializeLink(prevLink);
    const patch = { [`system.links.${existingId}.type`]: resolvedType };
    if (label) patch[`system.links.${existingId}.label`] = String(label).trim();
    await target.update(patch);
    return { id: existingId, updated: true, prev, hidden: mustHide };
  }

  const linkId = id || foundry.utils.randomID();
  const link = {
    from,
    to,
    type: resolvedType,
    label: String(label ?? "").trim(),
    author: game.user.id
  };
  await target.update({ [`system.links.${linkId}`]: link });
  if (!silent) playString();
  return { id: linkId, link, updated: false, hidden: mustHide };
}

/** Atualiza tipo e/ou rótulo (e opcionalmente visibilidade) de um fio. */
export async function updateLink(page, id, patch = {}) {
  const found = resolveLinkTarget(page, id);
  if (!found) return false;
  if (!ensureEditable(found.target)) return false;
  const update = {};
  if ("type" in patch && patch.type in page.system.legend) {
    update[`system.links.${id}.type`] = patch.type;
  }
  if ("label" in patch) {
    update[`system.links.${id}.label`] = String(patch.label ?? "").trim();
  }
  if (Object.keys(update).length) await found.target.update(update);

  if ("hidden" in patch && game.user.isGM && Boolean(patch.hidden) !== found.hidden) {
    if (patch.hidden) await hideLink(page, id);
    else await revealLink(page, id);
  }
  return true;
}

/** Remove um fio (público ou dos bastidores). */
export async function deleteLink(page, id) {
  const found = resolveLinkTarget(page, id);
  if (!found) return false;
  if (!ensureEditable(found.target)) return false;
  await found.target.update({ [`system.links.${id}`]: del() });
  return true;
}

/** Revela um fio dos bastidores (só se as duas pontas já estiverem visíveis no quadro público). */
export async function revealLink(page, id) {
  if (!ensureGM()) return false;
  const bs = getBackstagePage(page);
  const link = bs?.system?.links?.[id];
  if (!link) return false;
  if (!(link.from in page.system.nodes) || !(link.to in page.system.nodes)) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.RevealEndpointsFirst", { localize: true });
    return false;
  }
  await page.update({ [`system.links.${id}`]: serializeLink(link) });
  await bs.update({ [`system.links.${id}`]: del() });
  return true;
}

/** Oculta um fio público movendo-o para os bastidores. */
export async function hideLink(page, id) {
  if (!ensureGM()) return false;
  const link = page?.system?.links?.[id];
  if (!link) return false;
  const bs = await ensureBackstagePage(page);
  if (!bs) return false;
  await bs.update({ [`system.links.${id}`]: serializeLink(link) });
  await page.update({ [`system.links.${id}`]: del() });
  return true;
}

/** Revela de uma vez todos os cartões e fios dos bastidores ligados ao quadro. */
export async function revealAllBackstage(page) {
  if (!ensureGM()) return false;
  const bs = getBackstagePage(page);
  if (!bs) return false;
  const nodeEntries = Object.entries(bs.system.nodes);
  const linkEntries = Object.entries(bs.system.links);
  if (!nodeEntries.length && !linkEntries.length) return false;

  const pubUpdate = {};
  const bsUpdate = {};
  const visibleNodeIds = new Set(Object.keys(page.system.nodes));
  for (const [id, node] of nodeEntries) {
    pubUpdate[`system.nodes.${id}`] = serializeNode(node);
    bsUpdate[`system.nodes.${id}`] = del();
    visibleNodeIds.add(id);
  }
  for (const [id, link] of linkEntries) {
    if (visibleNodeIds.has(link.from) && visibleNodeIds.has(link.to)) {
      pubUpdate[`system.links.${id}`] = serializeLink(link);
    }
    bsUpdate[`system.links.${id}`] = del();
  }
  await page.update(pubUpdate);
  await bs.update(bsUpdate);
  const revealedIds = nodeEntries.map(([id]) => id);
  if (revealedIds.length) {
    playReveal();
    boardSocket.emitReveal(page.uuid, revealedIds);
  }
  return true;
}

/* ---------------------------------------- */
/*  Legenda e tema                          */
/* ---------------------------------------- */

/** Grava a legenda inteira (exclui removidas com ForcedDeletion; garante ao menos 1 entrada). */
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

/* ---------------------------------------- */
/*  Zonas de agrupamento e gestão do quadro */
/* ---------------------------------------- */

/** Cria uma zona de agrupamento no fundo do quadro. */
export async function addZone(page, {
  id = null, x = 0, y = 0, width = 420, height = 300,
  label = "", color = DEFAULT_ZONE_COLOR, locked = false, author = null
} = {}) {
  if (!ensureEditable(page)) return null;
  const zoneId = id || foundry.utils.randomID();
  const zone = serializeZone({ x, y, width, height, label, color, locked, author });
  await page.update({ [`system.zones.${zoneId}`]: zone });
  return { id: zoneId, zone };
}

/** Atualiza posição, tamanho, título, cor ou trava de uma zona. */
export async function updateZone(page, id, patch = {}) {
  if (!ensureEditable(page)) return false;
  const current = page?.system?.zones?.[id];
  if (!current) return false;
  const update = {};
  if ("x" in patch) update[`system.zones.${id}.x`] = roundCoord(patch.x);
  if ("y" in patch) update[`system.zones.${id}.y`] = roundCoord(patch.y);
  if ("width" in patch) update[`system.zones.${id}.width`] = Math.max(MIN_ZONE_SIZE.width, roundCoord(patch.width));
  if ("height" in patch) update[`system.zones.${id}.height`] = Math.max(MIN_ZONE_SIZE.height, roundCoord(patch.height));
  if ("label" in patch) update[`system.zones.${id}.label`] = String(patch.label ?? "").trim().slice(0, 80);
  if ("color" in patch) update[`system.zones.${id}.color`] = String(patch.color || DEFAULT_ZONE_COLOR);
  if ("locked" in patch) update[`system.zones.${id}.locked`] = Boolean(patch.locked);
  if (Object.keys(update).length) await page.update(update);
  return true;
}

/** Remove uma zona do quadro usando `ForcedDeletion`. */
export async function deleteZone(page, id) {
  if (!ensureEditable(page)) return false;
  if (!(id in (page?.system?.zones ?? {}))) return false;
  await page.update({ [`system.zones.${id}`]: del() });
  return true;
}

/** Renomeia a página do quadro (e atualiza o título dos bastidores ligados se for Mestre). */
export async function renameBoard(page, newName) {
  if (!ensureEditable(page)) return false;
  const clean = String(newName ?? "").trim().slice(0, 100);
  if (!clean || clean === page.name) return false;
  await page.update({ name: clean });
  const bs = getBackstagePage(page);
  if (bs) {
    await bs.update({ name: game.i18n.format("ALEM_DO_VEU.Backstage.AutoName", { board: clean }) });
  }
  return true;
}

/** Exclui a página do quadro (e sua página de bastidores se o usuário for Mestre). */
export async function deleteBoard(page) {
  if (!ensureEditable(page)) return false;
  const bs = getBackstagePage(page);
  if (bs) await bs.delete();
  await page.delete();
  return true;
}
