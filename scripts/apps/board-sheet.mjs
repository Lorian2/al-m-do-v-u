/**
 * Ficha da página de diário "alem-do-veu.board":
 * - Modo visualização (dentro do diário): miniatura ao vivo do quadro (BoardRenderer em modo leitura)
 *   + metadados + botão "Abrir quadro".
 * - Modo edição: configurações básicas da página (tema, escopo, bastidores) + botão "Abrir quadro".
 */
import { MODULE_ID } from "../constants.mjs";
import { mergeBoardView } from "../data/board-ops.mjs";
import { BoardRenderer } from "../render/renderer.mjs";
import { BoardApp } from "./board-app.mjs";

const Base = foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet;

export class BoardSheet extends Base {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-board-sheet"],
    window: {
      icon: "fa-solid fa-thumbtack"
    },
    actions: {
      openBoard: BoardSheet.#onOpenBoard
    }
  };

  static EDIT_PARTS = {
    header: Base.EDIT_PARTS.header,
    content: {
      template: `modules/${MODULE_ID}/templates/sheet-edit.hbs`,
      classes: ["standard-form"]
    },
    footer: Base.EDIT_PARTS.footer
  };

  static VIEW_PARTS = {
    content: {
      template: `modules/${MODULE_ID}/templates/sheet-view.hbs`,
      root: true
    }
  };

  constructor(options = {}) {
    super(options);
    this._previewRenderer = null;
    this._previewResize = null;
    this._previewHookId = null;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.page.system;
    Object.assign(context, {
      system,
      systemSource: this.page._source.system,
      systemFields: system.schema.fields,
      isGM: game.user.isGM,
      canEdit: this.page.isOwner,
      nodeCount: system.nodeCount,
      linkCount: system.linkCount,
      isEmpty: system.nodeCount === 0 && Object.keys(system.zones ?? {}).length === 0,
      scopeLabel: game.i18n.localize(`ALEM_DO_VEU.Scope.${system.scope}`),
      themeLabel: game.i18n.localize(`ALEM_DO_VEU.Theme.${system.theme}`)
    });
    return context;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#mountPreview();
  }

  _onClose(options) {
    this.#teardownPreview();
    super._onClose(options);
  }

  #mountPreview() {
    this.#teardownPreview();
    const host = this.element?.querySelector(".adv-sheet-preview-stage");
    if (!host) return;

    const renderer = new BoardRenderer(host, {
      panZoom: false,
      editable: false,
      canHide: false,
      allowDrop: false
    });
    const syncAndFit = () => {
      if (!this._previewRenderer) return;
      this._previewRenderer.sync(mergeBoardView(this.page.system, null, { showBackstage: false }));
      requestAnimationFrame(() => {
        if (this._previewRenderer && host.isConnected && host.clientWidth > 0) {
          this._previewRenderer.fit();
        }
      });
    };

    this._previewRenderer = renderer;
    syncAndFit();

    if (typeof ResizeObserver === "function") {
      this._previewResize = new ResizeObserver(() => {
        if (this._previewRenderer && host.isConnected && host.clientWidth > 0) {
          this._previewRenderer.fit();
        }
      });
      this._previewResize.observe(host);
    }

    this._previewHookId = Hooks.on("updateJournalEntryPage", updated => {
      if (updated === this.page) syncAndFit();
    });
  }

  #teardownPreview() {
    if (this._previewHookId != null) {
      Hooks.off("updateJournalEntryPage", this._previewHookId);
      this._previewHookId = null;
    }
    this._previewResize?.disconnect();
    this._previewResize = null;
    this._previewRenderer?.destroy();
    this._previewRenderer = null;
  }

  static #onOpenBoard() {
    BoardApp.open(this.page);
  }
}
