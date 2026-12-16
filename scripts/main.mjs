/**
 * Ponto de entrada do módulo "Além do Véu" (alem-do-veu).
 * Registra modelo de dados, ficha, configurações, queries, botão de cena e API pública.
 */
import { BOARD_TYPE, MODULE_ID } from "./constants.mjs";
import { BoardData } from "./data/board-model.mjs";
import * as store from "./data/board-store.mjs";
import { BoardApp } from "./apps/board-app.mjs";
import { BoardSheet } from "./apps/board-sheet.mjs";
import { LegendEditor } from "./apps/legend-editor.mjs";
import { LinkEditor } from "./apps/link-editor.mjs";
import { NodeEditor } from "./apps/node-editor.mjs";
import { registerQueries, requestCreatePersonalBoard, requestSuggestPolaroid } from "./net/queries.mjs";
import { registerSettings } from "./settings.mjs";
import { createBoard, findDefaultBoard, listBoards } from "./util.mjs";

/** Abre um quadro específico, o quadro padrão, ou cria o quadro do grupo (se for Mestre). */
async function openBoard(pageOrUuid = null) {
  let page = null;
  if (typeof pageOrUuid === "string") page = await fromUuid(pageOrUuid).catch(() => null);
  else if (pageOrUuid) page = pageOrUuid;

  if (!page) page = findDefaultBoard();
  if (!page) {
    if (game.user.isGM) {
      page = await createBoard({ scope: "group" });
    } else {
      ui.notifications.info("ALEM_DO_VEU.Notify.NoBoardsYet", { localize: true });
      return null;
    }
  }
  return BoardApp.open(page);
}

Hooks.once("init", () => {
  CONFIG.JournalEntryPage.dataModels[BOARD_TYPE] = BoardData;

  foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntryPage, MODULE_ID, BoardSheet, {
    types: [BOARD_TYPE],
    makeDefault: true,
    label: "ALEM_DO_VEU.Sheet.Label"
  });

  registerSettings();
  registerQueries();

  // API pública do módulo (ponto de extensão para adaptadores de sistema e macros).
  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      BoardApp,
      BoardData,
      NodeEditor,
      LinkEditor,
      LegendEditor,
      store,
      queries: { requestSuggestPolaroid, requestCreatePersonalBoard },
      openBoard,
      listBoards,
      findDefaultBoard,
      createBoard
    };
  }
});

// Botão nos controles de cena (aba de Notas / Diário) para abrir o quadro rapidamente.
Hooks.on("getSceneControlButtons", controls => {
  const target = controls.notes ?? controls.tokens;
  if (!target?.tools) return;
  target.tools.alemDoVeu = {
    name: "alemDoVeu",
    title: "ALEM_DO_VEU.Controls.OpenBoard",
    icon: "fa-solid fa-thumbtack",
    order: Object.keys(target.tools).length,
    button: true,
    visible: true,
    onChange: () => { openBoard(); }
  };
});
