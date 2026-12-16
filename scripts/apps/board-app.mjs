/**
 * Janela do quadro de investigação.
 * Um quadro = uma página "alem-do-veu.board". Uma janela por página.
 */
import { MODULE_ID } from "../constants.mjs";
import { BoardRenderer } from "../render/renderer.mjs";
import { isView } from "../render/viewport.mjs";
import { openLinkedDocument } from "../util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class BoardApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-board-app"],
    window: {
      icon: "fa-solid fa-thumbtack",
      resizable: true,
      contentClasses: ["adv-board-content"]
    },
    position: { width: 1100, height: 720 },
    actions: {
      zoomIn: BoardApp.#onZoomIn,
      zoomOut: BoardApp.#onZoomOut,
      fit: BoardApp.#onFit,
      resetZoom: BoardApp.#onResetZoom
    }
  };

  static PARTS = {
    toolbar: { template: `modules/${MODULE_ID}/templates/board-toolbar.hbs` },
    stage: { template: `modules/${MODULE_ID}/templates/board-stage.hbs` }
  };

  /** Id da janela de uma página (uma janela por quadro). */
  static idFor(page) {
    return `${MODULE_ID}-board-${page.parent?.id ?? "x"}-${page.id}`;
  }

  /** Abre (ou traz para a frente) a janela de um quadro. */
  static open(page) {
    const existing = foundry.applications.instances.get(BoardApp.idFor(page));
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new BoardApp({ page });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    const { page, ...rest } = options;
    super({ ...rest, id: BoardApp.idFor(page) });
    /** @type {JournalEntryPage} */
    this.page = page;
    /** @type {BoardRenderer|null} */
    this.renderer = null;
    this._hooks = [];
    this._saveTimer = null;
  }

  get title() {
    return this.page.name;
  }

  /** Chave da vista deste usuário neste quadro (fica só no navegador, não grava no mundo). */
  get viewKey() {
    return `${MODULE_ID}.view.${game.world.id}.${this.page.uuid}`;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.page.system;
    return Object.assign(context, {
      canEdit: this.page.isOwner,
      nodeCount: system.nodeCount,
      linkCount: system.linkCount,
      zoomLabel: this.#zoomLabel()
    });
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this._hooks.push(["updateJournalEntryPage", Hooks.on("updateJournalEntryPage", (page) => {
      if (page !== this.page) return;
      this.renderer?.sync(page.system);
      this.render({ parts: ["toolbar"], window: { title: this.title } });
    })]);
    this._hooks.push(["deleteJournalEntryPage", Hooks.on("deleteJournalEntryPage", (page) => {
      if (page === this.page) this.close();
    })]);
    this._hooks.push(["deleteJournalEntry", Hooks.on("deleteJournalEntry", (entry) => {
      if (entry === this.page.parent) this.close();
    })]);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const stage = this.element.querySelector(".adv-stage-host");
    if (!stage || this.renderer?.stage === stage) return;
    this.renderer?.destroy();
    this.renderer = new BoardRenderer(stage);
    this.renderer.sync(this.page.system);
    this.renderer.addEventListener("viewchange", () => this.#onViewChange());
    stage.addEventListener("dblclick", event => this.#onDoubleClick(event));
    this.#restoreView();
  }

  _onClose(options) {
    super._onClose(options);
    for (const [name, id] of this._hooks) Hooks.off(name, id);
    this._hooks = [];
    this.#saveView();
    this.renderer?.destroy();
    this.renderer = null;
  }

  /* ---------------------------------------- */

  #restoreView() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.viewKey)); } catch { saved = null; }
    // Espera o layout para medir a área do quadro.
    requestAnimationFrame(() => {
      if (!this.renderer) return;
      if (isView(saved)) this.renderer.setView(saved, { emit: false });
      else this.renderer.fit();
      this.#updateZoomLabel();
    });
  }

  #onViewChange() {
    this.#updateZoomLabel();
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.#saveView(), 500);
  }

  #saveView() {
    clearTimeout(this._saveTimer);
    if (!this.renderer) return;
    try { localStorage.setItem(this.viewKey, JSON.stringify(this.renderer.view)); } catch { /* cheio ou bloqueado */ }
  }

  #zoomLabel() {
    return `${Math.round((this.renderer?.view.zoom ?? 1) * 100)}%`;
  }

  #updateZoomLabel() {
    const label = this.element?.querySelector("[data-zoom-label]");
    if (label) label.textContent = this.#zoomLabel();
  }

  async #onDoubleClick(event) {
    const card = event.target.closest(".adv-node");
    if (card?.dataset.uuid) await openLinkedDocument(card.dataset.uuid);
  }

  static #onZoomIn() { this.renderer?.zoomBy(1.25); }
  static #onZoomOut() { this.renderer?.zoomBy(0.8); }
  static #onFit() { this.renderer?.fit(); }
  static #onResetZoom() {
    if (!this.renderer) return;
    this.renderer.zoomBy(1 / this.renderer.view.zoom);
  }
}
