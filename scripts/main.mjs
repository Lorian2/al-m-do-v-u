/**
 * Ponto de entrada do módulo "Além do Véu" (alem-do-veu).
 * Registra modelo de dados, ficha, camada de cena, configurações, queries e API pública.
 */
import { BOARD_TYPE, MODULE_ID } from "./constants.mjs";
import { k4ltAdapter } from "./adapters/k4lt.mjs";
import {
  buildCardFromDocument, getAdapter, getDocumentCardMeta, getDocumentRelations,
  getSystemBoardDefaults, listAdapters, registerAdapter, unregisterAdapter
} from "./adapters/registry.mjs";
import { computeRadialPositions, importActorWeb } from "./adapters/web-import.mjs";
import { BoardData } from "./data/board-model.mjs";
import * as store from "./data/board-store.mjs";
import { historyFor } from "./data/history.mjs";
import * as recorded from "./data/recorded-ops.mjs";
import { buildSampleBoardData, createSampleBoard } from "./data/starter-board.mjs";
import { BoardApp } from "./apps/board-app.mjs";
import { BoardSheet } from "./apps/board-sheet.mjs";
import { LegendEditor } from "./apps/legend-editor.mjs";
import { LinkEditor } from "./apps/link-editor.mjs";
import { NodeEditor } from "./apps/node-editor.mjs";
import {
  pinDocumentToBoard, registerContextMenus, registerKeybindings,
  registerShowBoardListener, toggleDefaultBoard
} from "./integrations.mjs";
import { registerQueries, requestCreatePersonalBoard, requestSuggestPolaroid } from "./net/queries.mjs";
import { boardSocket } from "./net/socket.mjs";
import { uploadBoardImage } from "./net/upload.mjs";
import { exportBoardToPng, renderBoardToCanvas } from "./render/export-png.mjs";
import * as sound from "./sound.mjs";
import { BoardSceneLayer, projectBoardOnScene, promptProjectBoard } from "./scene/layer.mjs";
import { sceneOverlay } from "./scene/projection-overlay.mjs";
import * as projectionStore from "./scene/projection-store.mjs";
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

  CONFIG.Canvas.layers.alemDoVeu = {
    layerClass: BoardSceneLayer,
    group: "interface"
  };

  registerSettings({
    onShowProjectionsChange: visible => sceneOverlay.setVisible(visible)
  });
  registerKeybindings();
  registerContextMenus();
  registerQueries();
  registerAdapter("k4lt", k4ltAdapter);

  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      BoardApp,
      BoardData,
      BoardSceneLayer,
      NodeEditor,
      LinkEditor,
      LegendEditor,
      store,
      recorded,
      historyFor,
      socket: boardSocket,
      sound,
      uploadBoardImage,
      exportBoardToPng,
      renderBoardToCanvas,
      registerAdapter,
      unregisterAdapter,
      getAdapter,
      listAdapters,
      buildCardFromDocument,
      getDocumentCardMeta,
      getDocumentRelations,
      getSystemBoardDefaults,
      computeRadialPositions,
      importActorWeb,
      buildSampleBoardData,
      createSampleBoard,
      pinDocumentToBoard,
      toggleDefaultBoard,
      queries: { requestSuggestPolaroid, requestCreatePersonalBoard },
      scene: {
        overlay: sceneOverlay,
        projectBoardOnScene,
        promptProjectBoard,
        ...projectionStore
      },
      openBoard,
      listBoards,
      findDefaultBoard,
      createBoard
    };
  }
});

// Sincronização das projeções editáveis na cena e canal de socket
Hooks.once("ready", () => {
  boardSocket.register();
  registerShowBoardListener();
  Hooks.callAll(`${MODULE_ID}.ready`, game.modules.get(MODULE_ID)?.api);
});

Hooks.on("canvasReady", () => {
  sceneOverlay.setVisible(game.settings.get(MODULE_ID, "showSceneProjections"));
  sceneOverlay.syncScene(canvas.scene);
});

Hooks.on("canvasPan", () => {
  sceneOverlay.syncTransform();
});

Hooks.on("updateScene", (scene, diff) => {
  if (scene !== sceneOverlay.scene && scene !== canvas?.scene) return;
  if (diff?.flags?.[MODULE_ID] || "flags" in (diff ?? {})) {
    sceneOverlay.syncScene(scene);
  }
});

Hooks.on("updateJournalEntryPage", page => {
  sceneOverlay.syncBoardPage(page);
});

Hooks.on("deleteJournalEntryPage", () => {
  if (sceneOverlay.scene) sceneOverlay.syncScene(sceneOverlay.scene);
});

Hooks.on("deleteJournalEntry", () => {
  if (sceneOverlay.scene) sceneOverlay.syncScene(sceneOverlay.scene);
});
