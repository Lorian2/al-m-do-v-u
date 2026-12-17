/**
 * Registro de adaptadores por sistema (`api.registerAdapter(systemId, adapter)`).
 * O núcleo do Além do Véu nunca lê `doc.system`: toda leitura específica de sistema
 * fica isolada aqui dentro e cai com segurança no adaptador genérico.
 */
import { DEFAULT_PIN, NODE_KINDS } from "../constants.mjs";
import { extractDocumentCard } from "../data/board-ops.mjs";
import { genericAdapter } from "./generic.mjs";

/** @type {Map<string, object>} */
const adapters = new Map();

function activeSystemId(explicit) {
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  return globalThis.game?.system?.id ?? "generic";
}

/**
 * Registra um adaptador opcional para um sistema do Foundry (ex.: "k4lt", "dnd5e", "CoC7").
 * Outros módulos podem chamar `game.modules.get("alem-do-veu").api.registerAdapter(...)`.
 */
export function registerAdapter(systemId, adapter) {
  const id = String(systemId ?? "").trim();
  if (!id) throw new Error("alem-do-veu | registerAdapter exige um systemId não vazio.");
  if (!adapter || typeof adapter !== "object") {
    throw new Error(`alem-do-veu | Adaptador inválido para "${id}".`);
  }
  const normalized = {
    ...genericAdapter,
    ...adapter,
    id
  };
  adapters.set(id, normalized);
  return normalized;
}

/** Remove um adaptador registrado pelo id do sistema. */
export function unregisterAdapter(systemId) {
  return adapters.delete(String(systemId ?? "").trim());
}

/** Retorna o adaptador do sistema informado (ou do sistema ativo), caindo no genérico. */
export function getAdapter(systemId = null) {
  return adapters.get(activeSystemId(systemId)) ?? genericAdapter;
}

/** Lista os ids de sistemas com adaptadores registrados. */
export function listAdapters() {
  return [...adapters.keys()];
}

/**
 * Constrói os dados iniciais de um cartão a partir de um documento arrastado da barra lateral.
 * Sempre começa pelo extrator agnóstico e aplica o adaptador do sistema dentro de um try/catch.
 */
export function buildCardFromDocument(doc, { systemId = null, user = null, isGM = null } = {}) {
  const base = extractDocumentCard(doc);
  if (!base) return null;

  const adapter = getAdapter(systemId);
  const ctx = {
    user: user ?? globalThis.game?.user ?? null,
    isGM: isGM ?? Boolean(globalThis.game?.user?.isGM)
  };

  let enriched = base;
  if (typeof adapter.enrichDocumentCard === "function") {
    try {
      const out = adapter.enrichDocumentCard(doc, { ...base }, ctx);
      if (out && typeof out === "object") enriched = { ...base, ...out };
    } catch (err) {
      console.warn(`alem-do-veu | Adaptador "${adapter.id}" falhou em enrichDocumentCard:`, err);
    }
  }

  return {
    kind: NODE_KINDS.includes(enriched.kind) ? enriched.kind : "polaroid",
    img: enriched.img || null,
    caption: String(enriched.caption ?? base.caption ?? "").trim(),
    body: String(enriched.body ?? "").trim(),
    color: enriched.color ? String(enriched.color) : null,
    pin: String(enriched.pin || DEFAULT_PIN),
    uuid: enriched.uuid ?? base.uuid ?? null
  };
}

/**
 * Metadados somente leitura extraídos pelo adaptador do sistema para exibição no NodeEditor.
 * @returns {Array<{ label: string, value: string }>}
 */
export function getDocumentCardMeta(doc, { systemId = null, user = null, isGM = null } = {}) {
  if (!doc) return [];
  const adapter = getAdapter(systemId);
  if (typeof adapter.getCardMeta !== "function") return [];
  const ctx = {
    user: user ?? globalThis.game?.user ?? null,
    isGM: isGM ?? Boolean(globalThis.game?.user?.isGM)
  };
  try {
    const rows = adapter.getCardMeta(doc, ctx);
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(r => r && typeof r.label === "string" && typeof r.value === "string" && r.value.trim())
      .map(r => ({ label: r.label.trim(), value: r.value.trim() }))
      .slice(0, 6);
  } catch (err) {
    console.warn(`alem-do-veu | Adaptador "${adapter.id}" falhou em getCardMeta:`, err);
    return [];
  }
}

/**
 * Retorna documentos relacionados a um documento (ex.: contatos ligados a um PJ no k4lt),
 * usados pelo importador de teia de relacionamentos.
 */
export function getDocumentRelations(doc, { systemId = null, user = null, isGM = null } = {}) {
  if (!doc) return [];
  const adapter = getAdapter(systemId);
  if (typeof adapter.getRelatedDocuments !== "function") return [];
  const ctx = {
    user: user ?? globalThis.game?.user ?? null,
    isGM: isGM ?? Boolean(globalThis.game?.user?.isGM)
  };
  try {
    const rows = adapter.getRelatedDocuments(doc, ctx);
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(r => r && typeof r.name === "string" && r.name.trim())
      .map(r => ({
        name: r.name.trim(),
        targetUuid: typeof r.targetUuid === "string" && r.targetUuid.trim() ? r.targetUuid.trim() : null,
        fallbackUuid: typeof r.fallbackUuid === "string" && r.fallbackUuid.trim() ? r.fallbackUuid.trim() : null,
        summary: String(r.summary ?? "").trim(),
        linkType: String(r.linkType ?? "confirmed").trim() || "confirmed",
        linkLabel: String(r.linkLabel ?? "").trim(),
        img: typeof r.img === "string" && r.img.trim() ? r.img.trim() : null,
        pin: typeof r.pin === "string" && r.pin.trim() ? r.pin.trim() : null
      }));
  } catch (err) {
    console.warn(`alem-do-veu | Adaptador "${adapter.id}" falhou em getRelatedDocuments:`, err);
    return [];
  }
}

/** Retorna sugestões padrão de tema e legenda do sistema ativo (opcional na criação de quadros). */
export function getSystemBoardDefaults(systemId = null) {
  const adapter = getAdapter(systemId);
  return {
    adapterId: adapter.id,
    defaultTheme: adapter.defaultTheme || "cork",
    presetLegend: adapter.presetLegend ? structuredClone(adapter.presetLegend) : null
  };
}
