/**
 * Construtor de quadro de investigação de exemplo ("O Caso da Rua das Cinzas").
 * Serve como compêndio vivo pronto para uso em 1 clique — bilíngue (pt-BR / en),
 * demonstrando os 4 tipos de cartão, fios com legenda KULT e bastidores ocultos do Mestre.
 */
import { BOARD_TYPE } from "../constants.mjs";
import { KULT_PRESET_LEGEND } from "../adapters/k4lt.mjs";
import { createBoard } from "../util.mjs";

const COPY = {
  pt: {
    name: "Exemplo — O Caso da Rua das Cinzas",
    q1Cap: "Quem abriu a fenda na Rua das Cinzas?",
    q1Body: "Todos os relatos convergem para o subsolo do nº 412.",
    p1Cap: "Helena Voss — Antiquária",
    p2Cap: "Prédio 412 — Rua das Cinzas",
    c1Cap: "Gazeta Nocturna — 14/10",
    c1Body: "Três moradores relatam um corredor sem fim no subsolo do nº 412. A polícia encerrou o inquérito em menos de 24 horas.",
    n1Cap: "Horário do blecaute",
    n1Body: "03:17 — câmeras da rua travaram no mesmo segundo. Cheiro forte de ozônio e cinza fria.",
    h1Cap: "O Zelador — Guardião da Passagem",
    l1: "comprou a chave do subsolo",
    l2: "epicentro do desaparecimento",
    l3: "inquérito arquivado",
    l4: "álibi do zelador não bate",
    l5: "símbolo no livro-caixa",
    hl1: "serve à Ilusão",
    hl2: "cortou a luz às 03:16"
  },
  en: {
    name: "Sample — The Ash Street Case",
    q1Cap: "Who tore the veil on Ash Street?",
    q1Body: "Every lead converges on the basement of Building 412.",
    p1Cap: "Helena Voss — Antiquarian",
    p2Cap: "Building 412 — Ash Street",
    c1Cap: "Nightly Gazette — Oct 14",
    c1Body: "Three tenants report an endless corridor beneath #412. Police closed the inquiry in under 24 hours.",
    n1Cap: "Blackout timestamp",
    n1Body: "03:17 — every street camera froze on the exact same second. Sharp smell of ozone and cold ash.",
    h1Cap: "The Janitor — Keeper of the Threshold",
    l1: "bought the basement key",
    l2: "disappearance epicenter",
    l3: "case buried",
    l4: "janitor's alibi fails",
    l5: "sigil in the ledger",
    hl1: "serves the Illusion",
    hl2: "cut the breaker at 03:16"
  }
};

/**
 * Monta os dados puros do quadro de exemplo (sem globais do Foundry, testável no Node).
 * @param {string} [lang="pt-BR"]
 * @param {{ author?: string, theme?: "cork"|"kult" }} [options]
 */
export function buildSampleBoardData(lang = "pt-BR", { author = "", theme = "kult" } = {}) {
  const isEn = String(lang ?? "").toLowerCase().startsWith("en");
  const t = isEn ? COPY.en : COPY.pt;
  const now = Date.now();

  const nodes = {
    nQuestion: {
      kind: "question",
      x: 330, y: 195, rotation: 0.5,
      img: null,
      caption: t.q1Cap,
      body: t.q1Body,
      color: "#b3121b",
      uuid: null,
      pin: "#b3121b",
      author, createdAt: now
    },
    nSuspect: {
      kind: "polaroid",
      x: 30, y: 10, rotation: -3,
      img: "icons/svg/mystery-man.svg",
      caption: t.p1Cap,
      body: "",
      color: null,
      uuid: null,
      pin: "#d49b2a",
      author, createdAt: now
    },
    nPlace: {
      kind: "polaroid",
      x: 650, y: 15, rotation: 2.5,
      img: "icons/svg/house.svg",
      caption: t.p2Cap,
      body: "",
      color: null,
      uuid: null,
      pin: "#b3121b",
      author, createdAt: now
    },
    nClipping: {
      kind: "clipping",
      x: 15, y: 345, rotation: 1.5,
      img: "icons/svg/book.svg",
      caption: t.c1Cap,
      body: t.c1Body,
      color: null,
      uuid: null,
      pin: "#262224",
      author, createdAt: now
    },
    nNote: {
      kind: "note",
      x: 660, y: 340, rotation: -2.5,
      img: null,
      caption: t.n1Cap,
      body: t.n1Body,
      color: "#f3dc7a",
      uuid: null,
      pin: "#1f4fa3",
      author, createdAt: now
    }
  };

  const links = {
    l1: { from: "nSuspect", to: "nQuestion", type: "suspicion", label: t.l1, author },
    l2: { from: "nPlace", to: "nQuestion", type: "confirmed", label: t.l2, author },
    l3: { from: "nClipping", to: "nPlace", type: "confirmed", label: t.l3, author },
    l4: { from: "nNote", to: "nPlace", type: "contradiction", label: t.l4, author },
    l5: { from: "nClipping", to: "nSuspect", type: "illusion", label: t.l5, author }
  };

  const backstage = {
    nodes: {
      nSecret: {
        kind: "polaroid",
        x: 340, y: -70, rotation: -1.5,
        img: "icons/svg/mystery-man.svg",
        caption: t.h1Cap,
        body: "",
        color: null,
        uuid: null,
        pin: "#7a2eb2",
        author, createdAt: now
      }
    },
    links: {
      hl1: { from: "nSecret", to: "nQuestion", type: "pact", label: t.hl1, author },
      hl2: { from: "nSecret", to: "nNote", type: "confirmed", label: t.hl2, author }
    }
  };

  return {
    name: t.name,
    theme,
    legend: structuredClone(KULT_PRESET_LEGEND),
    nodes,
    links,
    backstage
  };
}

/**
 * Cria um quadro de investigação de exemplo completo no Foundry (incluindo bastidores para o Mestre).
 * @param {{ name?: string, scope?: "group"|"personal", theme?: "cork"|"kult", ownerId?: string, withBackstage?: boolean }} [options]
 */
export async function createSampleBoard({
  name = "", scope = "group", theme = "kult", ownerId = game.user.id, withBackstage = true
} = {}) {
  const sample = buildSampleBoardData(game.i18n.lang, { author: game.user.id, theme });
  const page = await createBoard({
    name: name || sample.name,
    scope,
    theme: sample.theme,
    ownerId,
    legend: sample.legend,
    nodes: sample.nodes,
    links: sample.links
  });

  if (page && withBackstage && game.user.isGM && scope !== "backstage" && page.parent) {
    const [bs] = await page.parent.createEmbeddedDocuments("JournalEntryPage", [{
      name: game.i18n.format("ALEM_DO_VEU.Backstage.AutoName", { board: page.name }),
      type: BOARD_TYPE,
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
      system: {
        scope: "backstage",
        theme: sample.theme,
        nodes: sample.backstage.nodes,
        links: sample.backstage.links
      }
    }]);
    if (bs) await page.update({ "system.backstage": bs.uuid });
  }

  return page;
}
