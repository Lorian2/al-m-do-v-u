/**
 * Constantes compartilhadas. Sem globais do Foundry: este arquivo é importado pelos testes no Node.
 */
export const MODULE_ID = "alem-do-veu";
export const BOARD_TYPE = `${MODULE_ID}.board`;

/** Tipos de cartão. v1: só polaroid; v1.1 acrescenta "note", "clipping" e "question". */
export const NODE_KINDS = ["polaroid"];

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

/** Medidas da polaroid em unidades do quadro (1 unidade = 1 px no zoom 100%). */
export const POLAROID = Object.freeze({
  width: 180,
  height: 214,
  photo: 160,
  /** Onde fica o alfinete, a partir do canto de cima à esquerda do cartão. */
  pin: { x: 90, y: 12 }
});

export const DEFAULT_PIN = "#b3121b";
