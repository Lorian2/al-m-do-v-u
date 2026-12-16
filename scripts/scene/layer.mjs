/**
 * Camada de interação do Foundry V14 (`InteractionLayer`) para projetar e editar
 * quadros de investigação diretamente sobre a cena.
 */
import { MODULE_ID } from "../constants.mjs";
import { mergeBoardView } from "../data/board-ops.mjs";
import { getBackstagePage } from "../data/board-store.mjs";
import { listBoards } from "../util.mjs";
import { computeFrameBoardView, DEFAULT_PROJECTION_SIZE, defaultProjectionRect } from "./projection-math.mjs";
import { sceneOverlay } from "./projection-overlay.mjs";
import { addProjection } from "./projection-store.mjs";

const { InteractionLayer } = foundry.canvas.layers;
const { DialogV2 } = foundry.applications.api;

/** Diálogo para o Mestre escolher um quadro e projetá-lo na cena atual. */
export async function promptProjectBoard(scene = canvas?.scene, preselectedBoard = null) {
  if (!game.user.isGM) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.GMOnly", { localize: true });
    return null;
  }
  if (!scene) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.NoActiveScene", { localize: true });
    return null;
  }
  const boards = listBoards();
  if (!boards.length) {
    ui.notifications.info("ALEM_DO_VEU.Notify.NoBoardsYet", { localize: true });
    return null;
  }

  const esc = foundry.utils.escapeHTML;
  const options = boards.map(p => {
    const sel = preselectedBoard && p.uuid === preselectedBoard.uuid ? "selected" : "";
    const scope = game.i18n.localize(`ALEM_DO_VEU.Scope.${p.system.scope}`);
    return `<option value="${p.uuid}" ${sel}>[${esc(scope)}] ${esc(p.name)}</option>`;
  }).join("");

  const content = `
    <div class="form-group">
      <label>${game.i18n.localize("ALEM_DO_VEU.Scene.DialogBoard")}</label>
      <div class="form-fields">
        <select name="boardUuid">${options}</select>
      </div>
    </div>
    <div class="form-group">
      <label>${game.i18n.localize("ALEM_DO_VEU.Scene.DialogWidth")}</label>
      <div class="form-fields">
        <input type="number" name="width" value="${DEFAULT_PROJECTION_SIZE.width}" min="420" step="50">
      </div>
    </div>
    <div class="form-group">
      <label>${game.i18n.localize("ALEM_DO_VEU.Scene.DialogHeight")}</label>
      <div class="form-fields">
        <input type="number" name="height" value="${DEFAULT_PROJECTION_SIZE.height}" min="300" step="50">
      </div>
    </div>
    <div class="form-group">
      <label>${game.i18n.localize("ALEM_DO_VEU.Scene.DialogOpacity")}</label>
      <div class="form-fields">
        <input type="range" name="opacity" min="0.3" max="1" step="0.05" value="0.96">
      </div>
    </div>`;

  const result = await DialogV2.input({
    window: { title: game.i18n.localize("ALEM_DO_VEU.Scene.ProjectTitle"), icon: "fa-solid fa-display" },
    content,
    ok: { label: game.i18n.localize("ALEM_DO_VEU.Scene.ProjectConfirm") }
  });
  if (!result?.boardUuid) return null;

  return projectBoardOnScene(scene, result.boardUuid, {
    width: Number(result.width || DEFAULT_PROJECTION_SIZE.width),
    height: Number(result.height || DEFAULT_PROJECTION_SIZE.height),
    opacity: Number(result.opacity ?? 0.96)
  });
}

/** Projeta um quadro na cena calculando posição central e enquadramento automático dos cartões. */
export async function projectBoardOnScene(scene, boardUuid, { width = DEFAULT_PROJECTION_SIZE.width, height = DEFAULT_PROJECTION_SIZE.height, opacity = 0.96 } = {}) {
  if (!scene || !boardUuid) return null;
  const page = await fromUuid(boardUuid).catch(() => null);
  if (!page) return null;

  const sceneRect = canvas?.dimensions?.sceneRect ?? { x: 0, y: 0, width: scene.width ?? 2400, height: scene.height ?? 1600 };
  const pivot = canvas?.ready ? canvas.stage?.pivot : null;
  const rect = defaultProjectionRect(sceneRect, pivot, { width, height });
  const bs = game.user.isGM && page.system.scope !== "backstage" ? getBackstagePage(page) : null;
  const merged = mergeBoardView(page.system, bs?.system ?? null, { showBackstage: true });
  const fit = computeFrameBoardView(merged.nodes, rect.width, rect.height);

  const created = await addProjection(scene, {
    boardUuid: page.uuid,
    ...rect,
    ...fit,
    opacity
  });
  if (created && canvas?.alemDoVeu) {
    sceneOverlay.syncScene(scene);
    canvas.alemDoVeu.activate();
  }
  return created;
}

export class BoardSceneLayer extends InteractionLayer {
  static get layerOptions() {
    return foundry.utils.mergeObject(super.layerOptions, {
      name: "alemDoVeu",
      zIndex: 210
    });
  }

  static prepareSceneControls() {
    return {
      name: "alemDoVeu",
      order: 90,
      title: "ALEM_DO_VEU.Scene.ControlTitle",
      layer: "alemDoVeu",
      icon: "fa-solid fa-thumbtack",
      visible: true,
      activeTool: "interact",
      onChange: (event, active) => {
        if (active) canvas.alemDoVeu?.activate();
      },
      tools: {
        interact: {
          name: "interact",
          order: 1,
          title: "ALEM_DO_VEU.Scene.ToolInteract",
          icon: "fa-solid fa-hand-pointer"
        },
        project: {
          name: "project",
          order: 2,
          title: "ALEM_DO_VEU.Scene.ToolProject",
          icon: "fa-solid fa-display",
          button: true,
          visible: game.user.isGM,
          onChange: () => { promptProjectBoard(); }
        },
        toggleVisible: {
          name: "toggleVisible",
          order: 3,
          title: "ALEM_DO_VEU.Scene.ToolToggleVisible",
          icon: "fa-solid fa-eye",
          toggle: true,
          active: game.settings.get(MODULE_ID, "showSceneProjections"),
          onChange: (_event, toggled) => {
            game.settings.set(MODULE_ID, "showSceneProjections", toggled);
          }
        },
        openWindow: {
          name: "openWindow",
          order: 4,
          title: "ALEM_DO_VEU.Scene.OpenWindow",
          icon: "fa-solid fa-up-right-from-square",
          button: true,
          onChange: () => { game.modules.get(MODULE_ID)?.api?.openBoard(); }
        }
      }
    };
  }

  async _draw(options) {
    await super._draw(options);
    sceneOverlay.setVisible(game.settings.get(MODULE_ID, "showSceneProjections"));
    sceneOverlay.syncScene(canvas.scene);
  }

  async _tearDown(options) {
    sceneOverlay.setInteractive(false);
    sceneOverlay.teardown();
    return super._tearDown(options);
  }

  _activate() {
    super._activate();
    sceneOverlay.setInteractive(true);
  }

  _deactivate() {
    super._deactivate();
    sceneOverlay.setInteractive(false);
  }
}
