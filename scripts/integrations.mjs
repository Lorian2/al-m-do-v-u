/**
 * Integrações globais do Além do Véu com o Foundry V14:
 * - Atalho de teclado configurável (Shift+B por padrão) para abrir/fechar o quadro.
 * - Menu de contexto "Pregar no Além do Véu" na barra lateral (Atores, Itens, Diários, Páginas e Cenas).
 * - Receptor do evento "Mostrar aos jogadores" (`showBoard`) via socket.
 */
import { BOARD_TYPE, MODULE_ID } from "./constants.mjs";
import { buildCardFromDocument, getDocumentRelations } from "./adapters/registry.mjs";
import { importActorWeb } from "./adapters/web-import.mjs";
import { BoardApp } from "./apps/board-app.mjs";
import { centeredCardPos } from "./data/board-ops.mjs";
import { recordedAddNode } from "./data/recorded-ops.mjs";
import { boardSocket } from "./net/socket.mjs";
import { createBoard, findDefaultBoard, listBoards } from "./util.mjs";

const DIRECTORY_HOOKS = [
  ["getActorContextOptions", () => game.actors],
  ["getItemContextOptions", () => game.items],
  ["getJournalEntryContextOptions", () => game.journal],
  ["getSceneContextOptions", () => game.scenes]
];

/** Encontra o quadro editável preferido: a janela aberta (se editável) ou o quadro padrão editável. */
export function resolveEditableBoard() {
  const openApp = [...foundry.applications.instances.values()]
    .find(a => a instanceof BoardApp && a.page?.isOwner && a.page.system?.scope !== "backstage");
  if (openApp) return { page: openApp.page, app: openApp };
  const boards = listBoards().filter(p => p.isOwner);
  const page = boards.find(p => p.system?.scope === "group") ?? boards[0] ?? null;
  return { page, app: null };
}

/** Calcula uma posição livre para pregar um cartão vindo do menu de contexto sem empilhar exatamente em cima. */
function nextPinPosition(page, app, kind) {
  const base = app?.renderer?.viewportCenter?.() ?? { x: 240, y: 180 };
  const existing = Object.values(page.system?.nodes ?? {});
  let pos = centeredCardPos(base.x, base.y, kind);
  for (let tries = 0; tries < 24; tries++) {
    const overlaps = existing.some(n => Math.hypot(n.x - pos.x, n.y - pos.y) < 36);
    if (!overlaps) break;
    pos = { x: pos.x + 28, y: pos.y + 24 };
  }
  return pos;
}

/** Prega um documento qualquer (Ator, Item, Diário, Página, Cena) diretamente no quadro ativo/padrão. */
export async function pinDocumentToBoard(doc, { board = null } = {}) {
  if (!doc || (doc.documentName === "JournalEntryPage" && doc.type === BOARD_TYPE)) return null;
  const card = buildCardFromDocument(doc);
  if (!card) return null;

  let page = board;
  let app = null;
  if (!page) {
    const resolved = resolveEditableBoard();
    page = resolved.page;
    app = resolved.app;
  }
  if (!page) {
    if (game.user.isGM) page = await createBoard({ scope: "group" });
    else {
      ui.notifications.warn("ALEM_DO_VEU.Notify.NoEditableBoard", { localize: true });
      return null;
    }
  }
  if (!page?.isOwner) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.ReadOnlyBoard", { localize: true });
    return null;
  }

  const pos = nextPinPosition(page, app, card.kind || "polaroid");
  const created = await recordedAddNode(page, {
    ...pos,
    ...card,
    hidden: Boolean(app?.canUseBackstage && app?.hiddenMode)
  });
  if (created) {
    app?.renderer?.select("node", created.id);
    ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Notify.PinnedToBoard", {
      name: card.caption || doc.name || "",
      board: page.name
    }));
  }
  return created;
}

/** Importa a teia de relacionamentos de um Ator no quadro ativo/padrão (ou cria o quadro do grupo se GM). */
export async function importActorWebToBoard(actor, { board = null } = {}) {
  if (!actor) return null;
  let page = board;
  let app = null;
  if (!page) {
    const resolved = resolveEditableBoard();
    page = resolved.page;
    app = resolved.app;
  }
  if (!page) {
    if (game.user.isGM) page = await createBoard({ scope: "group" });
    else {
      ui.notifications.warn("ALEM_DO_VEU.Notify.NoEditableBoard", { localize: true });
      return null;
    }
  }
  return importActorWeb(page, actor, {
    app,
    hidden: Boolean(app?.canUseBackstage && app?.hiddenMode)
  });
}

/** Abre o quadro padrão ou fecha a janela do Além do Véu se já houver uma aberta. */
export async function toggleDefaultBoard() {
  const openApps = [...foundry.applications.instances.values()].filter(a => a instanceof BoardApp);
  if (openApps.length) {
    await openApps[openApps.length - 1].close();
    return null;
  }
  let page = findDefaultBoard();
  if (!page) {
    if (game.user.isGM) page = await createBoard({ scope: "group" });
    else {
      ui.notifications.info("ALEM_DO_VEU.Notify.NoBoardsYet", { localize: true });
      return null;
    }
  }
  return BoardApp.open(page);
}

/** Registra o atalho de teclado global (deve ser chamado dentro de `Hooks.once("init")`). */
export function registerKeybindings() {
  if (!game.keybindings?.register) return;
  game.keybindings.register(MODULE_ID, "toggleBoard", {
    name: "ALEM_DO_VEU.Keybindings.ToggleBoard.Name",
    hint: "ALEM_DO_VEU.Keybindings.ToggleBoard.Hint",
    editable: [{ key: "KeyB", modifiers: ["Shift"] }],
    onDown: () => {
      toggleDefaultBoard();
      return true;
    },
    precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL
  });
}

function canPinAnything() {
  return game.user.isGM || listBoards().some(p => p.isOwner);
}

/** Registra "Pregar no Além do Véu" nos menus de contexto da barra lateral e das páginas de diário. */
export function registerContextMenus() {
  for (const [hookName, getCollection] of DIRECTORY_HOOKS) {
    Hooks.on(hookName, (_app, options) => {
      options.push({
        label: "ALEM_DO_VEU.Context.PinToBoard",
        icon: "fa-solid fa-thumbtack",
        visible: li => {
          if (!canPinAnything()) return false;
          const id = li.closest?.("[data-entry-id]")?.dataset?.entryId ?? li.dataset?.entryId;
          const doc = id ? getCollection()?.get(id) : null;
          return !!doc;
        },
        onClick: (_event, li) => {
          const id = li.closest?.("[data-entry-id]")?.dataset?.entryId ?? li.dataset?.entryId;
          const doc = id ? getCollection()?.get(id) : null;
          if (doc) pinDocumentToBoard(doc);
        }
      });
    });
  }

  Hooks.on("getActorContextOptions", (_app, options) => {
    options.push({
      label: "ALEM_DO_VEU.Context.ImportWeb",
      icon: "fa-solid fa-diagram-project",
      visible: li => {
        if (!canPinAnything()) return false;
        const id = li.closest?.("[data-entry-id]")?.dataset?.entryId ?? li.dataset?.entryId;
        const actor = id ? game.actors?.get(id) : null;
        return !!actor && getDocumentRelations(actor).length > 0;
      },
      onClick: (_event, li) => {
        const id = li.closest?.("[data-entry-id]")?.dataset?.entryId ?? li.dataset?.entryId;
        const actor = id ? game.actors?.get(id) : null;
        if (actor) importActorWebToBoard(actor);
      }
    });
  });

  Hooks.on("getJournalEntryPageContextOptions", (app, options) => {
    options.push({
      label: "ALEM_DO_VEU.Context.PinToBoard",
      icon: "fa-solid fa-thumbtack",
      visible: li => {
        if (!canPinAnything()) return false;
        const page = app?.entry?.pages?.get(li.dataset?.pageId);
        return !!page && page.type !== BOARD_TYPE;
      },
      onClick: (_event, li) => {
        const page = app?.entry?.pages?.get(li.dataset?.pageId);
        if (page) pinDocumentToBoard(page);
      }
    });
  });
}

/** Escuta o pedido do Mestre ("Mostrar aos jogadores") e abre/foca o quadro no cliente. */
export function registerShowBoardListener() {
  boardSocket.addEventListener("showBoard", async e => {
    const { boardUuid, focusNodeId, userName, userColor } = e.detail;
    const page = await fromUuid(boardUuid).catch(() => null);
    if (!page || page.type !== BOARD_TYPE) return;
    if (!page.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER)) return;

    const app = BoardApp.open(page);
    if (focusNodeId && focusNodeId in (page.system?.nodes ?? {})) {
      app?.focusOnNode?.(focusNodeId, { pingBy: userName, pingColor: userColor });
    }
  });
}
