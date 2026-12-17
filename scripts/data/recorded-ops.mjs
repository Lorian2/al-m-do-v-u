/**
 * Operações de escrita do quadro registradas na pilha de Desfazer / Refazer (`historyFor(page.uuid)`).
 * Cada função delega ao `board-store.mjs` e grava um comando reversível que usa o store direto
 * (evitando re-empilhar ao desfazer ou refazer).
 */
import {
  addLink, addNode, addZone, captureLinkSnapshot, captureNodesSnapshot, deleteLink, deleteNodes,
  deleteZone, hideNode, moveNodes, resolveNodeTarget, restoreSnapshot, revealNode,
  updateLink, updateNode, updateZone
} from "./board-store.mjs";
import { historyFor } from "./history.mjs";

/** Cria cartão registrando no histórico de Undo/Redo. */
export async function recordedAddNode(page, opts = {}) {
  const created = await addNode(page, opts);
  if (!created) return null;
  const snap = { ...created.node };
  const id = created.id;
  const hidden = created.hidden;
  historyFor(page.uuid).push({
    label: "addNode",
    undo: async () => { await deleteNodes(page, [id]); },
    redo: async () => { await addNode(page, { ...snap, id, hidden, silent: true }); }
  });
  return created;
}

/** Move um ou vários cartões registrando posições anteriores e novas. */
export async function recordedMoveNodes(page, positions = {}, prevPositions = null) {
  const before = {};
  for (const id of Object.keys(positions)) {
    if (prevPositions?.[id]) {
      before[id] = { x: prevPositions[id].x, y: prevPositions[id].y };
    } else {
      const found = resolveNodeTarget(page, id);
      if (found) before[id] = { x: found.node.x, y: found.node.y };
    }
  }
  const ok = await moveNodes(page, positions);
  if (!ok || !Object.keys(before).length) return ok;
  const after = structuredClone(positions);
  historyFor(page.uuid).push({
    label: "moveNodes",
    undo: async () => { await moveNodes(page, before, { force: true }); },
    redo: async () => { await moveNodes(page, after, { force: true }); }
  });
  return ok;
}

/** Edita campos de um cartão registrando o estado anterior. */
export async function recordedUpdateNode(page, id, patch = {}) {
  const found = resolveNodeTarget(page, id);
  if (!found) return false;
  const prevPatch = {
    kind: found.node.kind,
    img: found.node.img,
    caption: found.node.caption,
    body: found.node.body,
    color: found.node.color ? String(found.node.color) : null,
    pin: String(found.node.pin),
    stamp: String(found.node.stamp ?? ""),
    locked: Boolean(found.node.locked),
    rotation: found.node.rotation,
    uuid: found.node.uuid,
    hidden: found.hidden
  };
  const nextPatch = { ...patch };
  const ok = await updateNode(page, id, nextPatch);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "updateNode",
    undo: async () => { await updateNode(page, id, prevPatch); },
    redo: async () => { await updateNode(page, id, nextPatch); }
  });
  return true;
}

/** Alterna a trava (`locked`) de um cartão com suporte a Undo/Redo. */
export async function recordedToggleLock(page, id) {
  const found = resolveNodeTarget(page, id);
  if (!found) return false;
  const next = !found.node.locked;
  const ok = await updateNode(page, id, { locked: next });
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "toggleLock",
    undo: async () => { await updateNode(page, id, { locked: !next }); },
    redo: async () => { await updateNode(page, id, { locked: next }); }
  });
  return true;
}

/** Exclui cartões não-travados (e fios conectados) registrando snapshot completo para restauração fiel. */
export async function recordedDeleteNodes(page, ids = [], { force = false } = {}) {
  const list = [...new Set(ids)].filter(id => {
    const found = resolveNodeTarget(page, id);
    return found && (force || !found.node.locked);
  });
  if (!list.length) return false;
  const snap = captureNodesSnapshot(page, list);
  const hasAny = Object.keys(snap.publicNodes).length || Object.keys(snap.backstageNodes).length;
  if (!hasAny) return false;
  const ok = await deleteNodes(page, list, { force });
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "deleteNodes",
    undo: async () => { await restoreSnapshot(page, snap); },
    redo: async () => { await deleteNodes(page, list, { force: true }); }
  });
  return true;
}

/** Oculta um cartão (e seus fios públicos) com suporte a Undo. */
export async function recordedHideNode(page, id) {
  const snap = captureNodesSnapshot(page, [id]);
  const publicLinkIds = Object.keys(snap.publicLinks);
  const ok = await hideNode(page, id);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "hideNode",
    undo: async () => {
      await revealNode(page, id);
      if (publicLinkIds.length) {
        await restoreSnapshot(page, { publicLinks: snap.publicLinks });
        for (const lid of publicLinkIds) {
          // Limpa duplicata dos bastidores se ainda existir
          await deleteLink(page, lid).catch(() => {});
        }
        await restoreSnapshot(page, { publicLinks: snap.publicLinks });
      }
    },
    redo: async () => { await hideNode(page, id); }
  });
  return true;
}

/** Revela um cartão dos bastidores com suporte a Undo. */
export async function recordedRevealNode(page, id) {
  const ok = await revealNode(page, id);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "revealNode",
    undo: async () => { await hideNode(page, id); },
    redo: async () => { await revealNode(page, id); }
  });
  return true;
}

/** Cria (ou atualiza) um fio registrando no histórico. */
export async function recordedAddLink(page, opts = {}) {
  const created = await addLink(page, opts);
  if (!created) return null;
  if (created.updated && created.prev) {
    const prev = created.prev;
    const id = created.id;
    const nextPatch = { type: opts.type, label: opts.label || prev.label };
    historyFor(page.uuid).push({
      label: "updateLink",
      undo: async () => { await updateLink(page, id, { type: prev.type, label: prev.label }); },
      redo: async () => { await updateLink(page, id, nextPatch); }
    });
    return created;
  }
  const id = created.id;
  const link = { ...created.link };
  const hidden = created.hidden;
  historyFor(page.uuid).push({
    label: "addLink",
    undo: async () => { await deleteLink(page, id); },
    redo: async () => { await addLink(page, { ...link, id, hidden, silent: true }); }
  });
  return created;
}

/** Edita um fio registrando no histórico. */
export async function recordedUpdateLink(page, id, patch = {}) {
  const snap = captureLinkSnapshot(page, id);
  if (!snap) return false;
  const prevPatch = { type: snap.link.type, label: snap.link.label, hidden: snap.hidden };
  const nextPatch = { ...patch };
  const ok = await updateLink(page, id, nextPatch);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "updateLink",
    undo: async () => { await updateLink(page, id, prevPatch); },
    redo: async () => { await updateLink(page, id, nextPatch); }
  });
  return true;
}

/** Exclui um fio registrando snapshot completo para restauração. */
export async function recordedDeleteLink(page, id) {
  const snap = captureLinkSnapshot(page, id);
  if (!snap) return false;
  const ok = await deleteLink(page, id);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "deleteLink",
    undo: async () => {
      if (snap.hidden) await restoreSnapshot(page, { backstageLinks: { [id]: snap.link } });
      else await restoreSnapshot(page, { publicLinks: { [id]: snap.link } });
    },
    redo: async () => { await deleteLink(page, id); }
  });
  return true;
}

/** Cria uma zona de agrupamento registrando no histórico. */
export async function recordedAddZone(page, opts = {}) {
  const created = await addZone(page, opts);
  if (!created) return null;
  const id = created.id;
  const snap = { ...created.zone };
  historyFor(page.uuid).push({
    label: "addZone",
    undo: async () => { await deleteZone(page, id); },
    redo: async () => { await addZone(page, { ...snap, id }); }
  });
  return created;
}

/** Edita / move / redimensiona uma zona registrando no histórico. */
export async function recordedUpdateZone(page, id, patch = {}, prevOverride = null) {
  const cur = page?.system?.zones?.[id];
  if (!cur) return false;
  const prev = prevOverride ?? {
    x: cur.x,
    y: cur.y,
    width: cur.width,
    height: cur.height,
    label: cur.label,
    color: String(cur.color),
    locked: Boolean(cur.locked)
  };
  const next = { ...patch };
  const ok = await updateZone(page, id, next);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "updateZone",
    undo: async () => { await updateZone(page, id, prev); },
    redo: async () => { await updateZone(page, id, next); }
  });
  return true;
}

/** Exclui uma zona registrando snapshot para restauração. */
export async function recordedDeleteZone(page, id) {
  const cur = page?.system?.zones?.[id];
  if (!cur) return false;
  const snap = {
    x: cur.x, y: cur.y, width: cur.width, height: cur.height,
    label: cur.label, color: String(cur.color), locked: Boolean(cur.locked), author: cur.author
  };
  const ok = await deleteZone(page, id);
  if (!ok) return false;
  historyFor(page.uuid).push({
    label: "deleteZone",
    undo: async () => { await addZone(page, { ...snap, id }); },
    redo: async () => { await deleteZone(page, id); }
  });
  return true;
}
