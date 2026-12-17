/**
 * Importação da teia de relacionamentos de um Ator (ex.: itens `relationship` de um PJ no `k4lt`).
 * Reaproveita cartões já presentes no quadro, dispõe novos contatos em leque radial ao redor
 * do personagem e agrupa tudo numa única ação desfazível no histórico (Ctrl+Z).
 */
import { cardMetricsOf } from "../constants.mjs";
import { centeredCardPos, roundCoord, sortedLegendEntries } from "../data/board-ops.mjs";
import { addLink, addNode, deleteLink, deleteNodes, getBackstagePage } from "../data/board-store.mjs";
import { historyFor } from "../data/history.mjs";
import { buildCardFromDocument, getDocumentRelations } from "./registry.mjs";

/**
 * Calcula `count` posições distribuídas em círculo ao redor de `center` (função pura, testada no Node).
 * Aumenta o raio automaticamente quando há muitos contatos para evitar sobreposição.
 */
export function computeRadialPositions(center, count, { radius = 290, startAngle = -Math.PI / 2 } = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return [];
  const r = n > 6 ? Math.round(radius + (n - 6) * 34) : radius;
  const step = (Math.PI * 2) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const angle = startAngle + i * step;
    out.push({
      x: roundCoord(center.x + Math.cos(angle) * r),
      y: roundCoord(center.y + Math.sin(angle) * r)
    });
  }
  return out;
}

function findNodeIdByUuid(page, uuid) {
  if (!uuid) return null;
  for (const [id, node] of Object.entries(page.system?.nodes ?? {})) {
    if (node.uuid === uuid) return { id, node, hidden: false };
  }
  const bs = getBackstagePage(page);
  if (bs) {
    for (const [id, node] of Object.entries(bs.system?.nodes ?? {})) {
      if (node.uuid === uuid) return { id, node, hidden: true };
    }
  }
  return null;
}

/**
 * Puxa um Ator e seus documentos relacionados para o quadro, ligando todos por fios.
 * Tudo o que for criado entra como 1 passo atômico no Undo/Redo (`historyFor(page.uuid)`).
 */
export async function importActorWeb(page, actor, { center = null, hidden = false, app = null } = {}) {
  if (!page?.isOwner || !actor) return null;
  const relations = getDocumentRelations(actor);
  if (!relations.length) {
    ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Notify.NoRelationsFound", { name: actor.name }));
    return { rootId: null, nodeIds: [], linkIds: [], nodesAdded: 0, linksAdded: 0 };
  }

  const createdNodes = [];
  const createdLinks = [];
  const viewCenter = center ?? app?.renderer?.viewportCenter?.() ?? { x: 260, y: 200 };

  // 1. Cartão raiz do personagem (reaproveita se já estiver no quadro)
  let rootFound = findNodeIdByUuid(page, actor.uuid);
  let rootId = rootFound?.id ?? null;
  let rootCenter = viewCenter;
  if (rootFound) {
    const m = cardMetricsOf(rootFound.node.kind);
    rootCenter = { x: rootFound.node.x + m.width / 2, y: rootFound.node.y + m.height / 2 };
  } else {
    const rootCard = buildCardFromDocument(actor);
    const pos = centeredCardPos(viewCenter.x, viewCenter.y, rootCard.kind);
    const created = await addNode(page, { ...pos, ...rootCard, hidden });
    if (!created) return null;
    rootId = created.id;
    createdNodes.push({ id: created.id, node: { ...created.node }, hidden: created.hidden });
  }

  // 2. Contatos ligados em círculo ao redor do personagem
  const fallbackLinkType = sortedLegendEntries(page.system.legend)[0]?.[0] ?? "confirmed";
  const radialPoints = computeRadialPositions(rootCenter, relations.length);
  const limited = CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED;

  for (let i = 0; i < relations.length; i++) {
    const rel = relations[i];
    let targetDoc = null;
    if (rel.targetUuid) {
      const resolved = await fromUuid(rel.targetUuid).catch(() => null);
      if (resolved && (game.user.isGM || resolved.testUserPermission?.(game.user, limited))) {
        targetDoc = resolved;
      }
    }

    const matchUuid = targetDoc?.uuid ?? rel.fallbackUuid;
    const existing = findNodeIdByUuid(page, matchUuid);
    let contactId = existing?.id ?? null;

    if (!contactId) {
      let card;
      if (targetDoc) {
        card = buildCardFromDocument(targetDoc);
      } else {
        card = {
          kind: "polaroid",
          img: rel.img || "icons/svg/mystery-man.svg",
          caption: rel.name,
          body: rel.summary,
          pin: rel.pin || "#d49b2a",
          uuid: rel.fallbackUuid
        };
      }
      const pt = radialPoints[i];
      const pos = centeredCardPos(pt.x, pt.y, card.kind);
      const created = await addNode(page, { ...pos, ...card, hidden, silent: true });
      if (created) {
        contactId = created.id;
        createdNodes.push({ id: created.id, node: { ...created.node }, hidden: created.hidden });
      }
    }

    if (contactId && contactId !== rootId) {
      const linkType = (rel.linkType in page.system.legend) ? rel.linkType : fallbackLinkType;
      const linkRes = await addLink(page, {
        from: rootId,
        to: contactId,
        type: linkType,
        label: rel.linkLabel,
        hidden,
        silent: i > 0
      });
      if (linkRes && !linkRes.updated) {
        createdLinks.push({ id: linkRes.id, link: { ...linkRes.link }, hidden: linkRes.hidden });
      }
    }
  }

  // Registra toda a teia como uma única entrada no Undo/Redo
  if (createdNodes.length || createdLinks.length) {
    const addedNodeIds = createdNodes.map(n => n.id);
    const addedLinkIds = createdLinks.map(l => l.id);
    historyFor(page.uuid).push({
      label: "importActorWeb",
      undo: async () => {
        for (const lid of addedLinkIds) await deleteLink(page, lid);
        if (addedNodeIds.length) await deleteNodes(page, addedNodeIds, { force: true });
      },
      redo: async () => {
        for (const item of createdNodes) {
          await addNode(page, { ...item.node, id: item.id, hidden: item.hidden, silent: true });
        }
        for (const item of createdLinks) {
          await addLink(page, { ...item.link, id: item.id, hidden: item.hidden, silent: true });
        }
      }
    });
  }

  ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Notify.WebImported", {
    name: actor.name,
    nodes: createdNodes.length,
    links: createdLinks.length,
    board: page.name
  }));

  if (app?.renderer && createdNodes.length) {
    app.renderer.fit([rootId, ...createdNodes.map(n => n.id)]);
  }

  return {
    rootId,
    nodeIds: createdNodes.map(n => n.id),
    linkIds: createdLinks.map(l => l.id),
    nodesAdded: createdNodes.length,
    linksAdded: createdLinks.length
  };
}
