/**
 * Utilitários que usam a API do Foundry (busca/criação de quadros e abertura de documentos).
 */
import { BOARD_TYPE, MODULE_ID } from "./constants.mjs";

/**
 * Abre o documento ligado a uma polaroid (clique duplo).
 * Se for página de diário, abre o diário direto naquela página; demais documentos abrem a ficha.
 */
export async function openLinkedDocument(uuid) {
  if (!uuid) return null;
  const doc = await fromUuid(uuid).catch(() => null);
  if (!doc) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.DocumentNotFound", { localize: true });
    return null;
  }
  if (!doc.testUserPermission?.(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED)) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.NoPermission", { localize: true });
    return null;
  }
  if (doc.documentName === "JournalEntryPage" && doc.parent?.sheet) {
    doc.parent.sheet.render({ force: true, pageId: doc.id });
    return doc;
  }
  doc.sheet?.render({ force: true });
  return doc;
}

/**
 * Lista todas as páginas de quadro visíveis ao usuário atual.
 * @param {{ includeBackstage?: boolean }} [options]
 * @returns {JournalEntryPage[]}
 */
export function listBoards({ includeBackstage = false } = {}) {
  const { OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const boards = [];
  for (const entry of game.journal) {
    if (!entry.testUserPermission(game.user, OBSERVER)) continue;
    for (const page of entry.pages) {
      if (page.type !== BOARD_TYPE) continue;
      if (!page.testUserPermission(game.user, OBSERVER)) continue;
      if (!includeBackstage && page.system?.scope === "backstage") continue;
      boards.push(page);
    }
  }
  return boards;
}

/** Retorna o quadro padrão (primeiro quadro de grupo visível, ou qualquer quadro visível). */
export function findDefaultBoard() {
  const boards = listBoards();
  return boards.find(p => p.system?.scope === "group") ?? boards[0] ?? null;
}

/**
 * Encontra ou cria o diário principal que abriga os quadros do módulo.
 * Usa uma flag no JournalEntry para não depender do nome (que pode ser traduzido ou renomeado).
 */
export async function ensureBoardsJournal() {
  const { OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const existing = game.journal.find(j => j.getFlag(MODULE_ID, "isContainer"));
  if (existing) return existing;
  return JournalEntry.create({
    name: game.i18n.localize("ALEM_DO_VEU.DefaultJournalName"),
    ownership: { default: OBSERVER },
    flags: { [MODULE_ID]: { isContainer: true } }
  });
}

/**
 * Cria um novo quadro (página "alem-do-veu.board") e retorna a página criada.
 * @param {{ name?: string, scope?: "group"|"personal"|"backstage", theme?: "cork"|"kult", ownerId?: string, journal?: JournalEntry, legend?: object, nodes?: object, links?: object }} [options]
 */
export async function createBoard({
  name, scope = "group", theme = "cork", ownerId = game.user.id, journal,
  legend = null, nodes = null, links = null
} = {}) {
  const { OWNER, NONE } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const entry = journal ?? await ensureBoardsJournal();
  const ownership = scope === "group"
    ? { default: OWNER }
    : scope === "personal"
      ? { default: NONE, [ownerId]: OWNER }
      : { default: NONE };
  const defaultName = scope === "group"
    ? game.i18n.localize("ALEM_DO_VEU.DefaultGroupBoardName")
    : scope === "personal"
      ? game.i18n.format("ALEM_DO_VEU.DefaultPersonalBoardName", { user: game.users.get(ownerId)?.name ?? "" })
      : game.i18n.localize("ALEM_DO_VEU.DefaultBackstageBoardName");
  const system = { scope, theme };
  if (legend && typeof legend === "object") system.legend = legend;
  if (nodes && typeof nodes === "object") system.nodes = nodes;
  if (links && typeof links === "object") system.links = links;
  const [page] = await entry.createEmbeddedDocuments("JournalEntryPage", [{
    name: name || defaultName,
    type: BOARD_TYPE,
    ownership,
    system
  }]);
  return page;
}

/** Rótulo legível de um tipo de fio da legenda (respeita rótulo customizado ou cai na tradução). */
export function legendLabel(key, entry) {
  if (entry?.label) return entry.label;
  const i18nKey = `ALEM_DO_VEU.Legend.${key}`;
  return game.i18n.has(i18nKey) ? game.i18n.localize(i18nKey) : key;
}
