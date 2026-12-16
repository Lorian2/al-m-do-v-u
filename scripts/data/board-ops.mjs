/**
 * Operações puras sobre os dados do quadro (sem globais do Foundry, testadas no Node).
 */
import { DEFAULT_PIN, POLAROID } from "../constants.mjs";

/** Cores prontas de alfinete para escolha rápida no editor. */
export const PIN_COLORS = Object.freeze([
  "#b3121b", // vermelho clássico
  "#d49b2a", // dourado / latão
  "#1f4fa3", // azul
  "#2d7a4f", // verde
  "#ebe4d6", // marfim
  "#262224"  // preto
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

/** Converte um ponto do quadro (cursor) no canto superior esquerdo de uma polaroid centrada nele. */
export function centeredPolaroidPos(wx, wy) {
  return {
    x: roundCoord(wx - POLAROID.width / 2),
    y: roundCoord(wy - POLAROID.height / 2)
  };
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
