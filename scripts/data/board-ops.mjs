/**
 * Operações puras sobre os dados do quadro (sem globais do Foundry, testadas no Node).
 */
import { cardMetricsOf, DEFAULT_NOTE_COLOR, DEFAULT_PIN } from "../constants.mjs";

/** Cores prontas de alfinete para escolha rápida no editor. */
export const PIN_COLORS = Object.freeze([
  "#b3121b", // vermelho clássico
  "#d49b2a", // dourado / latão
  "#1f4fa3", // azul
  "#2d7a4f", // verde
  "#ebe4d6", // marfim
  "#262224"  // preto
]);

/** Cores prontas de papel para post-its. */
export const NOTE_COLORS = Object.freeze([
  DEFAULT_NOTE_COLOR, // amarelo clássico
  "#f0b5b1",          // rosa suave
  "#b9e2c4",          // verde menta
  "#b8d8f2",          // azul pálido
  "#e9dec6"           // papel kraft claro
]);

export function roundCoord(n) {
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function clampRotation(deg) {
  if (!Number.isFinite(deg)) return 0;
  return Math.round(Math.max(-30, Math.min(30, deg)) * 10) / 10;
}

/** Pequena inclinação aleatória (-4,5° a +4,5°) para dar o ar de "pregado à mão". */
export function randomRotation(rng = Math.random) {
  return clampRotation((rng() * 9) - 4.5);
}

/** Procura um fio já existente entre dois cartões (em qualquer direção). */
export function findExistingLink(links, a, b) {
  for (const [id, link] of Object.entries(links ?? {})) {
    if ((link.from === a && link.to === b) || (link.from === b && link.to === a)) {
      return [id, link];
    }
  }
  return null;
}

/** Ids de todos os fios ligados a um cartão. */
export function findConnectedLinkIds(links, nodeId) {
  const ids = [];
  for (const [id, link] of Object.entries(links ?? {})) {
    if (link.from === nodeId || link.to === nodeId) ids.push(id);
  }
  return ids;
}

/** Entradas da legenda ordenadas por `sort` e depois pela chave. */
export function sortedLegendEntries(legend) {
  return Object.entries(legend ?? {}).sort(([ka, a], [kb, b]) =>
    ((a?.sort ?? 0) - (b?.sort ?? 0)) || ka.localeCompare(kb)
  );
}

/**
 * Extrai imagem, legenda e uuid de qualquer Documento do Foundry sem tocar em `doc.system`.
 * Funciona para Actor, Item, JournalEntry, JournalEntryPage e Scene em qualquer sistema.
 */
export function extractDocumentCard(doc) {
  if (!doc) return null;
  let img = null;
  if (typeof doc.img === "string" && doc.img) {
    img = doc.img;
  } else if (doc.type === "image" && typeof doc.src === "string" && doc.src) {
    img = doc.src;
  } else if (typeof doc.thumb === "string" && doc.thumb) {
    img = doc.thumb;
  } else if (typeof doc.background?.src === "string" && doc.background.src) {
    img = doc.background.src;
  } else if (doc.pages) {
    const pages = Array.isArray(doc.pages) ? doc.pages : [...(doc.pages.values?.() ?? [])];
    const imagePage = pages.find(p => p.type === "image" && p.src);
    if (imagePage) img = imagePage.src;
  }
  return {
    img,
    caption: String(doc.name ?? "").trim(),
    uuid: doc.uuid ?? null,
    pin: DEFAULT_PIN
  };
}

/** Converte um ponto do quadro (cursor) no canto superior esquerdo de um cartão centrado nele. */
export function centeredCardPos(wx, wy, kind = "polaroid") {
  const m = cardMetricsOf(kind);
  return {
    x: roundCoord(wx - m.width / 2),
    y: roundCoord(wy - m.height / 2)
  };
}

/** Alias de compatibilidade para polaroid. */
export function centeredPolaroidPos(wx, wy) {
  return centeredCardPos(wx, wy, "polaroid");
}

/** Gera uma chave segura para uma nova entrada de legenda (letras minúsculas, dígitos e hífen). */
export function slugifyKey(label, existingKeys = []) {
  const used = new Set(existingKeys);
  const base = String(label ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "fio";
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

/**
 * Mescla um quadro público com sua página de bastidores (só para o Mestre).
 * Cartões e fios vindos dos bastidores recebem `hidden: true` apenas em memória (para renderização);
 * no banco eles nunca entram na página pública, evitando vazamento pelo console dos jogadores.
 */
export function mergeBoardView(publicData, backstageData = null, { showBackstage = true } = {}) {
  const nodes = {};
  for (const [id, node] of Object.entries(publicData?.nodes ?? {})) {
    nodes[id] = { ...node, hidden: false };
  }
  const links = {};
  for (const [id, link] of Object.entries(publicData?.links ?? {})) {
    links[id] = { ...link, hidden: false };
  }

  let hiddenNodeCount = 0;
  let hiddenLinkCount = 0;
  if (backstageData) {
    hiddenNodeCount = Object.keys(backstageData.nodes ?? {}).length;
    hiddenLinkCount = Object.keys(backstageData.links ?? {}).length;
    if (showBackstage) {
      for (const [id, node] of Object.entries(backstageData.nodes ?? {})) {
        if (!(id in nodes)) nodes[id] = { ...node, hidden: true };
      }
      for (const [id, link] of Object.entries(backstageData.links ?? {})) {
        if (!(id in links)) links[id] = { ...link, hidden: true };
      }
    }
  }

  return {
    theme: publicData?.theme ?? "cork",
    legend: publicData?.legend ?? {},
    nodes,
    links,
    hiddenNodeCount,
    hiddenLinkCount
  };
}

/** Normaliza texto para busca (sem acentos, minúsculas). */
export function normalizeSearch(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Busca cartões e fios que contenham o termo (legenda, texto do corpo ou rótulo do fio).
 * @returns {{ nodeIds: Set<string>, linkIds: Set<string> }}
 */
export function matchBoardSearch(nodes, links, query) {
  const q = normalizeSearch(query);
  const nodeIds = new Set();
  const linkIds = new Set();
  if (!q) return { nodeIds, linkIds };

  for (const [id, node] of Object.entries(nodes ?? {})) {
    if (normalizeSearch(node.caption).includes(q) || normalizeSearch(node.body).includes(q)) {
      nodeIds.add(id);
    }
  }
  for (const [id, link] of Object.entries(links ?? {})) {
    if (normalizeSearch(link.label).includes(q)) {
      linkIds.add(id);
      if (link.from in (nodes ?? {})) nodeIds.add(link.from);
      if (link.to in (nodes ?? {})) nodeIds.add(link.to);
    }
  }
  return { nodeIds, linkIds };
}

/**
 * Vizinhança direta de um conjunto de cartões (para o modo "Focar"):
 * inclui os próprios cartões, os cartões ligados diretamente a eles e os fios entre eles.
 */
export function connectedNeighborhood(seedNodeIds, links) {
  const seeds = new Set(seedNodeIds ?? []);
  const nodeIds = new Set(seeds);
  const linkIds = new Set();
  for (const [id, link] of Object.entries(links ?? {})) {
    if (seeds.has(link.from) || seeds.has(link.to)) {
      linkIds.add(id);
      nodeIds.add(link.from);
      nodeIds.add(link.to);
    }
  }
  return { nodeIds, linkIds };
}

/** Retorna os ids de cartões cujo retângulo toca a caixa de seleção (marquee) em coordenadas do quadro. */
export function nodesInRect(nodes, rect) {
  const x1 = Math.min(rect.x1, rect.x2);
  const y1 = Math.min(rect.y1, rect.y2);
  const x2 = Math.max(rect.x1, rect.x2);
  const y2 = Math.max(rect.y1, rect.y2);
  const hits = [];
  for (const [id, node] of Object.entries(nodes ?? {})) {
    const m = cardMetricsOf(node.kind);
    const overlaps = node.x <= x2 && (node.x + m.width) >= x1 && node.y <= y2 && (node.y + m.height) >= y1;
    if (overlaps) hits.push(id);
  }
  return hits;
}
