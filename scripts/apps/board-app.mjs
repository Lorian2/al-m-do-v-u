/**
 * Janela do quadro de investigação.
 * Um quadro = uma página "alem-do-veu.board". Uma janela por página.
 */
import { MODULE_ID } from "../constants.mjs";
import { centeredPolaroidPos, extractDocumentCard, sortedLegendEntries } from "../data/board-ops.mjs";
import { addLink, addPolaroid, deleteLink, deleteNode, moveNode, setTheme } from "../data/board-store.mjs";
import { BoardInteraction } from "../render/interaction.mjs";
import { BoardRenderer } from "../render/renderer.mjs";
import { isView } from "../render/viewport.mjs";
import { legendLabel, openLinkedDocument } from "../util.mjs";
import { LegendEditor } from "./legend-editor.mjs";
import { LinkEditor } from "./link-editor.mjs";
import { NodeEditor } from "./node-editor.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class BoardApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-board-app"],
    window: {
      icon: "fa-solid fa-thumbtack",
      resizable: true,
      contentClasses: ["adv-board-content"]
    },
    position: { width: 1120, height: 740 },
    actions: {
      addPolaroid: BoardApp.#onAddPolaroid,
      toggleTheme: BoardApp.#onToggleTheme,
      editSelected: BoardApp.#onEditSelected,
      deleteSelected: BoardApp.#onDeleteSelected,
      selectLinkType: BoardApp.#onSelectLinkType,
      editLegend: BoardApp.#onEditLegend,
      zoomIn: BoardApp.#onZoomIn,
      zoomOut: BoardApp.#onZoomOut,
      fit: BoardApp.#onFit,
      resetZoom: BoardApp.#onResetZoom
    }
  };

  static PARTS = {
    toolbar: { template: `modules/${MODULE_ID}/templates/board-toolbar.hbs` },
    stage: { template: `modules/${MODULE_ID}/templates/board-stage.hbs` },
    legend: { template: `modules/${MODULE_ID}/templates/board-legend.hbs` }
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
    /** @type {BoardInteraction|null} */
    this.interaction = null;
    this.activeLinkType = sortedLegendEntries(page.system.legend)[0]?.[0] ?? "confirmed";
    this._hooks = [];
    this._saveTimer = null;
  }

  get title() {
    return this.page.name;
  }

  get viewKey() {
    return `${MODULE_ID}.view.${game.world.id}.${this.page.uuid}`;
  }

  /** Tipo de fio ativo atualmente (cai para o primeiro da legenda se o antigo foi apagado). */
  get currentLinkType() {
    if (this.activeLinkType && this.activeLinkType in this.page.system.legend) return this.activeLinkType;
    const first = sortedLegendEntries(this.page.system.legend)[0]?.[0] ?? "confirmed";
    this.activeLinkType = first;
    return first;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.page.system;
    const activeType = this.currentLinkType;
    const sel = this.renderer?.selection ?? { kind: null, id: null };
    return Object.assign(context, {
      canEdit: this.page.isOwner,
      theme: system.theme,
      isKult: system.theme === "kult",
      nodeCount: system.nodeCount,
      linkCount: system.linkCount,
      hasSelection: !!sel.id,
      zoomLabel: this.#zoomLabel(),
      legendItems: sortedLegendEntries(system.legend).map(([key, entry]) => ({
        key,
        label: legendLabel(key, entry),
        color: String(entry.color || "#b3121b"),
        dash: entry.dash,
        active: key === activeType
      }))
    });
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this._hooks.push(["updateJournalEntryPage", Hooks.on("updateJournalEntryPage", (page) => {
      if (page !== this.page) return;
      this.renderer?.setEditable(page.isOwner);
      this.renderer?.sync(page.system);
      this.render({ parts: ["toolbar", "legend"], window: { title: this.title } });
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
    this.interaction?.destroy();
    this.renderer?.destroy();
    this.renderer = new BoardRenderer(stage, {
      editable: this.page.isOwner,
      labels: {
        edit: game.i18n.localize("ALEM_DO_VEU.Common.Edit"),
        open: game.i18n.localize("ALEM_DO_VEU.NodeEditor.OpenDocument"),
        remove: game.i18n.localize("ALEM_DO_VEU.Common.Delete"),
        pinHint: game.i18n.localize("ALEM_DO_VEU.Hints.PinDrag")
      }
    });
    this.interaction = new BoardInteraction(this.renderer, {
      getActiveLinkStyle: () => this.page.system.legend[this.currentLinkType] ?? { color: "#b3121b", dash: "solid" }
    });
    this.#wireRendererEvents();
    this.renderer.sync(this.page.system);
    this.#restoreView();
  }

  _onClose(options) {
    super._onClose(options);
    for (const [name, id] of this._hooks) Hooks.off(name, id);
    this._hooks = [];
    this.#saveView();
    this.interaction?.destroy();
    this.interaction = null;
    this.renderer?.destroy();
    this.renderer = null;
  }

  /* ---------------------------------------- */
  /*  Eventos vindos do renderizador          */
  /* ---------------------------------------- */

  #wireRendererEvents() {
    const r = this.renderer;
    r.addEventListener("viewchange", () => this.#onViewChange());
    r.addEventListener("selectionchange", () => this.render({ parts: ["toolbar"] }));
    r.addEventListener("nodemove", async e => {
      await moveNode(this.page, e.detail.id, e.detail.x, e.detail.y);
    });
    r.addEventListener("nodeedit", e => {
      NodeEditor.open(this.page, { nodeId: e.detail.id });
    });
    r.addEventListener("nodedelete", async e => {
      await deleteNode(this.page, e.detail.id);
    });
    r.addEventListener("nodeopen", async e => {
      await openLinkedDocument(e.detail.uuid);
    });
    r.addEventListener("linkcreate", async e => {
      await addLink(this.page, { from: e.detail.from, to: e.detail.to, type: this.currentLinkType });
    });
    r.addEventListener("linkedit", e => {
      LinkEditor.open(this.page, e.detail.id);
    });
    r.addEventListener("linkdelete", async e => {
      await deleteLink(this.page, e.detail.id);
    });
    r.addEventListener("dropdocument", async e => {
      await this.#onDrop(e.detail.event, e.detail.world);
    });
  }

  async #onDrop(event, world) {
    if (!this.page.isOwner) return;
    const dragData = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    let doc = null;
    if (dragData?.uuid) {
      doc = await fromUuid(dragData.uuid).catch(() => null);
    } else if (dragData?.type) {
      const cls = foundry.utils.getDocumentClass(dragData.type);
      doc = await cls?.fromDropData?.(dragData).catch(() => null);
    }
    if (doc) {
      const card = extractDocumentCard(doc);
      if (!card) return;
      const pos = centeredPolaroidPos(world.x, world.y);
      const created = await addPolaroid(this.page, { ...pos, ...card });
      if (created) this.renderer?.select("node", created.id);
      return;
    }

    // Queda: URL de imagem arrastada direto para o quadro.
    const uri = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain") || "";
    if (/\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i.test(uri.trim())) {
      const pos = centeredPolaroidPos(world.x, world.y);
      const created = await addPolaroid(this.page, { ...pos, img: uri.trim() });
      if (created) this.renderer?.select("node", created.id);
    }
  }

  /* ---------------------------------------- */
  /*  Vista local                             */
  /* ---------------------------------------- */

  #restoreView() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.viewKey)); } catch { saved = null; }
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

  /* ---------------------------------------- */
  /*  Ações da barra e da legenda             */
  /* ---------------------------------------- */

  static #onAddPolaroid() {
    if (!this.page.isOwner || !this.renderer) return;
    const center = this.renderer.viewportCenter();
    NodeEditor.open(this.page, { position: centeredPolaroidPos(center.x, center.y) });
  }

  static async #onToggleTheme() {
    if (!this.page.isOwner) return;
    await setTheme(this.page, this.page.system.theme === "kult" ? "cork" : "kult");
  }

  static #onEditSelected() {
    if (!this.page.isOwner || !this.renderer) return;
    const { kind, id } = this.renderer.selection;
    if (kind === "node" && id) NodeEditor.open(this.page, { nodeId: id });
    else if (kind === "link" && id) LinkEditor.open(this.page, id);
  }

  static async #onDeleteSelected() {
    if (!this.page.isOwner || !this.renderer) return;
    const { kind, id } = this.renderer.selection;
    if (kind === "node" && id) await deleteNode(this.page, id);
    else if (kind === "link" && id) await deleteLink(this.page, id);
  }

  static #onSelectLinkType(event, target) {
    const type = target.dataset.type;
    if (!type || !(type in this.page.system.legend)) return;
    this.activeLinkType = type;
    this.render({ parts: ["legend"] });
  }

  static #onEditLegend() {
    if (!this.page.isOwner) return;
    LegendEditor.open(this.page);
  }

  static #onZoomIn() { this.renderer?.zoomBy(1.25); }
  static #onZoomOut() { this.renderer?.zoomBy(0.8); }
  static #onFit() { this.renderer?.fit(); }
  static #onResetZoom() {
    if (!this.renderer) return;
    this.renderer.zoomBy(1 / this.renderer.view.zoom);
  }
}
