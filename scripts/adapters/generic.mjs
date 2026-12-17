/**
 * Adaptador genérico (padrão de fábrica): 100% agnóstico de sistema.
 * Nunca lê `doc.system`; serve de base para qualquer sistema sem adaptador específico.
 */

const HTML_ENTITIES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  rsquo: "'",
  lsquo: "'",
  rdquo: "\"",
  ldquo: "\"",
  ndash: "–",
  mdash: "—",
  minus: "−",
  hellip: "…"
};

/** Remove tags HTML e entidades comuns, devolvendo um resumo curto em texto puro. */
export function stripHtml(html, maxLen = 180) {
  const raw = String(html ?? "");
  if (!raw.trim()) return "";
  const plain = raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|li|div|h[1-6])>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&([a-z]+);/gi, (m, name) => HTML_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
  if (!maxLen || plain.length <= maxLen) return plain;
  return `${plain.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export const genericAdapter = Object.freeze({
  id: "generic",
  defaultTheme: "cork",
  presetLegend: null,

  /** Enriquecimento padrão: mantém o cartão agnóstico como Polaroid. */
  enrichDocumentCard(_doc, baseCard) {
    return { ...baseCard, kind: baseCard.kind || "polaroid" };
  },

  /** Metadados extras exibidos no NodeEditor quando o cartão está ligado a um documento. */
  getCardMeta() {
    return [];
  },

  /** Documentos relacionados (ex.: teia de Relacionamentos de um PJ no k4lt). */
  getRelatedDocuments() {
    return [];
  }
});
