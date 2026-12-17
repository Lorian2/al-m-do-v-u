/**
 * Constantes compartilhadas. Sem globais do Foundry: este arquivo é importado pelos testes no Node.
 */
export const MODULE_ID = "alem-do-veu";
export const BOARD_TYPE = `${MODULE_ID}.board`;

/** Tipos de cartão: polaroid (v1) + post-it, recorte e pergunta/hipótese (v1.1). */
export const NODE_KINDS = ["polaroid", "note", "clipping", "question"];

/** Tipos de quadro: do grupo, pessoal de um jogador ou bastidores (só o Mestre vê). */
export const BOARD_SCOPES = ["group", "personal", "backstage"];

export const BOARD_THEMES = ["cork", "kult"];

export const STRING_DASHES = ["solid", "dashed", "dotted"];

/** Legenda inicial dos fios. O rótulo vazio usa a tradução de ALEM_DO_VEU.Legend.<chave>. */
export const DEFAULT_LEGEND = Object.freeze({
  confirmed: { label: "", color: "#b3121b", dash: "solid", sort: 0 },
  suspicion: { label: "", color: "#b3121b", dash: "dashed", sort: 1 },
  contradiction: { label: "", color: "#1f4fa3", dash: "solid", sort: 2 }
});

/** Medidas e posição do alfinete de cada tipo de cartão (1 unidade = 1 px no zoom 100%). */
export const CARD_METRICS = Object.freeze({
  polaroid: Object.freeze({ width: 180, height: 214, photo: 160, pin: Object.freeze({ x: 90, y: 12 }) }),
  note: Object.freeze({ width: 176, height: 176, pin: Object.freeze({ x: 88, y: 12 }) }),
  clipping: Object.freeze({ width: 244, height: 184, pin: Object.freeze({ x: 122, y: 12 }) }),
  question: Object.freeze({ width: 196, height: 152, pin: Object.freeze({ x: 98, y: 12 }) })
});

export const POLAROID = CARD_METRICS.polaroid;

export function cardMetricsOf(kind) {
  return CARD_METRICS[kind] ?? CARD_METRICS.polaroid;
}

export const DEFAULT_PIN = "#b3121b";
export const DEFAULT_NOTE_COLOR = "#f3dc7a";
export const DEFAULT_QUESTION_COLOR = "#b3121b";
export const DEFAULT_ZONE_COLOR = "#d49b2a";

/** Carimbos prontos estilo arquivo policial / KULT (também aceita texto livre). */
export const STAMP_PRESETS = Object.freeze([
  Object.freeze({ key: "suspect", color: "#c26a19" }),
  Object.freeze({ key: "dead", color: "#a8141c" }),
  Object.freeze({ key: "missing", color: "#b84b18" }),
  Object.freeze({ key: "cleared", color: "#286e49" }),
  Object.freeze({ key: "danger", color: "#8c0f16" }),
  Object.freeze({ key: "occult", color: "#6e259c" })
]);

export const MIN_ZONE_SIZE = Object.freeze({ width: 180, height: 140 });
