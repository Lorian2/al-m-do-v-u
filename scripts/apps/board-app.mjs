/**
 * Janela do quadro de investigação.
 * Um quadro = uma página "alem-do-veu.board". Uma janela por página.
 * Para o Mestre, mescla automaticamente a página de bastidores (cartões e fios ocultos).
 */
import { BOARD_TYPE, cardMetricsOf, DEFAULT_ZONE_COLOR, MODULE_ID } from "../constants.mjs";
import { buildCardFromDocument, getSystemBoardDefaults } from "../adapters/registry.mjs";
import { centeredCardPos, mergeBoardView, sortedLegendEntries, ZONE_COLORS, zoneRectForNodes } from "../data/board-ops.mjs";
import { deleteBoard, getBackstagePage, renameBoard, revealAllBackstage, setTheme } from "../data/board-store.mjs";
import { historyFor } from "../data/history.mjs";
import {
  recordedAddLink, recordedAddNode, recordedAddZone, recordedDeleteLink, recordedDeleteNodes,
  recordedDeleteZone, recordedHideNode, recordedMoveNodes, recordedRevealNode,
  recordedToggleLock, recordedUpdateZone
} from "../data/recorded-ops.mjs";
import { createSampleBoard } from "../data/starter-board.mjs";
import { requestCreatePersonalBoard } from "../net/queries.mjs";
import { bindBoardPresence, boardSocket } from "../net/socket.mjs";
import { extractImageFiles, uploadBoardImage } from "../net/upload.mjs";
import { promptProjectBoard } from "../scene/layer.mjs";
import { exportBoardToPng } from "../render/export-png.mjs";
import { BoardInteraction } from "../render/interaction.mjs";
import { BoardRenderer } from "../render/renderer.mjs";
import { isView } from "../render/viewport.mjs";
import { createBoard, legendLabel, listBoards, openLinkedDocument } from "../util.mjs";
import { LegendEditor } from "./legend-editor.mjs";
import { LinkEditor } from "./link-editor.mjs";
import { NodeEditor } from "./node-editor.mjs";

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class BoardApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-board-app"],
    window: {
      icon: "fa-solid fa-thumbtack",
      resizable: true,
      contentClasses: ["adv-board-content"]
    },
    position: { width: 1160, height: 740 },
    actions: {
      createBoard: BoardApp.#onCreateBoard,
      renameBoard: BoardApp.#onRenameBoard,
      deleteBoard: BoardApp.#onDeleteBoard,
      addCard: BoardApp.#onAddCard,
      addPolaroid: BoardApp.#onAddCard,
      addZone: BoardApp.#onAddZone,
      suggestPolaroid: BoardApp.#onSuggestPolaroid,
      toggleHiddenMode: BoardApp.#onToggleHiddenMode,
      toggleBackstageVisible: BoardApp.#onToggleBackstageVisible,
      revealAll: BoardApp.#onRevealAll,
      showPlayers: BoardApp.#onShowPlayers,
      projectScene: BoardApp.#onProjectScene,
      undo: BoardApp.#onUndo,
      redo: BoardApp.#onRedo,
      toggleTheme: BoardApp.#onToggleTheme,
      toggleLinkMode: BoardApp.#onToggleLinkMode,
      toggleFocus: BoardApp.#onToggleFocus,
      exportPng: BoardApp.#onExportPng,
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
    /** Mestre: criar novos cartões/fios diretamente nos bastidores. */
    this.hiddenMode = false;
    /** Mestre: exibir cartões/fios dos bastidores sobrepostos ao quadro. */
    this.showBackstage = true;
    this.searchQuery = "";
    this.focusMode = false;
    this.linkMode = false;
    this.history = historyFor(page.uuid);
    this._lastCursorWorld = null;
    this._pendingFocus = null;
    this._windowAbort = null;
    this._hooks = [];
    this._presenceAbort = null;
    this._saveTimer = null;
  }

  get title() {
    return this.page.name;
  }

  get viewKey() {
    return `${MODULE_ID}.view.${game.world.id}.${this.page.uuid}`;
  }

  get canUseBackstage() {
    return game.user.isGM && this.page.system.scope !== "backstage";
  }

  /** Dados mesclados (quadro público + bastidores, se for Mestre). */
  mergedData() {
    const bs = this.canUseBackstage ? getBackstagePage(this.page) : null;
    return mergeBoardView(this.page.system, bs?.system ?? null, { showBackstage: this.showBackstage });
  }

  get currentLinkType() {
    if (this.activeLinkType && this.activeLinkType in this.page.system.legend) return this.activeLinkType;
    const first = sortedLegendEntries(this.page.system.legend)[0]?.[0] ?? "confirmed";
    this.activeLinkType = first;
    return first;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.page.system;
    const merged = this.mergedData();
    const activeType = this.currentLinkType;
    const sel = this.renderer?.selection ?? { kind: null, id: null, ids: [] };
    const canEdit = this.page.isOwner;
    const canCreateBoard = game.user.isGM || game.settings.get(MODULE_ID, "allowPersonalBoards");
    const boards = listBoards().map(p => ({
      uuid: p.uuid,
      label: `[${game.i18n.localize(`ALEM_DO_VEU.Scope.${p.system.scope}`)}] ${p.name}`,
      selected: p.uuid === this.page.uuid
    }));

    return Object.assign(context, {
      canEdit,
      canSuggest: !canEdit,
      canCreateBoard,
      canUseBackstage: this.canUseBackstage,
      canShowPlayers: game.user.isGM && this.page.system.scope !== "backstage",
      canProjectScene: game.user.isGM && !!canvas?.scene && this.page.system.scope !== "backstage",
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      hiddenMode: this.hiddenMode,
      showBackstage: this.showBackstage,
      hiddenTotal: merged.hiddenNodeCount + merged.hiddenLinkCount,
      hiddenNodeCount: merged.hiddenNodeCount,
      hiddenLinkCount: merged.hiddenLinkCount,
      boards,
      theme: system.theme,
      isKult: system.theme === "kult",
      nodeCount: system.nodeCount,
      linkCount: system.linkCount,
      hasSelection: sel.ids.length > 0,
      canEditSelected: sel.ids.length === 1,
      multiSelectionCount: sel.ids.length > 1 ? sel.ids.length : 0,
      searchQuery: this.searchQuery,
      focusMode: this.focusMode,
      linkMode: this.linkMode,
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
      const bs = this.canUseBackstage ? getBackstagePage(this.page) : null;
      if (page !== this.page && page !== bs) return;
      this.renderer?.setEditable(this.page.isOwner, { canHide: this.canUseBackstage, allowDrop: true });
      this.renderer?.sync(this.mergedData());
      this.render({ parts: ["toolbar", "legend"], window: { title: this.title } });
    })]);
    this._hooks.push(["createJournalEntryPage", Hooks.on("createJournalEntryPage", (page) => {
      if (page.type === BOARD_TYPE) this.render({ parts: ["toolbar"] });
    })]);
    this._hooks.push(["deleteJournalEntryPage", Hooks.on("deleteJournalEntryPage", (page) => {
      if (page === this.page) return this.close();
      if (page.type === BOARD_TYPE) {
        this.renderer?.sync(this.mergedData());
        this.render({ parts: ["toolbar"] });
      }
    })]);
    this._hooks.push(["deleteJournalEntry", Hooks.on("deleteJournalEntry", (entry) => {
      if (entry === this.page.parent) this.close();
    })]);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);

    // Seletor de quadros e campo de busca na barra (re-anexados a cada renderização da parte toolbar)
    const switcher = this.element.querySelector("[data-board-select]");
    if (switcher && !switcher.dataset.bound) {
      switcher.dataset.bound = "1";
      switcher.addEventListener("change", async () => {
        const next = await fromUuid(switcher.value).catch(() => null);
        if (!next || next === this.page) return;
        BoardApp.open(next);
        await this.close();
      });
    }

    const searchInput = this.element.querySelector("[data-search-input]");
    if (searchInput && !searchInput.dataset.bound) {
      searchInput.dataset.bound = "1";
      searchInput.addEventListener("input", () => {
        this.searchQuery = searchInput.value;
        this.renderer?.setSearchQuery(this.searchQuery);
      });
      searchInput.addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          const res = this.renderer?.setSearchQuery(searchInput.value);
          if (res?.matchNodeIds?.length) this.renderer.fit(res.matchNodeIds);
        } else if (event.key === "Escape") {
          searchInput.value = "";
          this.searchQuery = "";
          this.renderer?.setSearchQuery("");
        }
      });
    }

    const stage = this.element.querySelector(".adv-stage-host");
    if (!stage || this.renderer?.stage === stage) return;
    this.interaction?.destroy();
    this.renderer?.destroy();
    this._presenceAbort?.abort();
    this._presenceAbort = new AbortController();
    this._windowAbort?.abort();
    this._windowAbort = new AbortController();
    this.history.addEventListener("change", () => this.#updateHistoryButtons(), { signal: this._windowAbort.signal });
    this.#bindWindowShortcuts(this._windowAbort.signal);
    this.renderer = new BoardRenderer(stage, {
      editable: this.page.isOwner,
      canHide: this.canUseBackstage,
      allowDrop: true,
      labels: {
        link: game.i18n.localize("ALEM_DO_VEU.Toolbar.LinkCardTooltip"),
        lock: game.i18n.localize("ALEM_DO_VEU.NodeEditor.LockToggle"),
        edit: game.i18n.localize("ALEM_DO_VEU.Common.Edit"),
        open: game.i18n.localize("ALEM_DO_VEU.NodeEditor.OpenDocument"),
        remove: game.i18n.localize("ALEM_DO_VEU.Common.Delete"),
        reveal: game.i18n.localize("ALEM_DO_VEU.Backstage.Reveal"),
        hide: game.i18n.localize("ALEM_DO_VEU.Backstage.Hide"),
        ping: game.i18n.localize("ALEM_DO_VEU.Presence.PingCard"),
        hiddenBadge: game.i18n.localize("ALEM_DO_VEU.Backstage.HiddenBadge"),
        lockedBadge: game.i18n.localize("ALEM_DO_VEU.NodeEditor.LockedLabel"),
        zoneUntitled: game.i18n.localize("ALEM_DO_VEU.Zone.Untitled"),
        pinHint: game.i18n.localize("ALEM_DO_VEU.Hints.PinDrag")
      }
    });
    this.interaction = new BoardInteraction(this.renderer, {
      getActiveLinkStyle: () => this.page.system.legend[this.currentLinkType] ?? { color: "#b3121b", dash: "solid" }
    });
    this.#wireRendererEvents();
    bindBoardPresence(this.renderer, this.page.uuid, this._presenceAbort.signal);
    this.renderer.sync(this.mergedData());
    this.#restoreView();
    if (this._pendingFocus) {
      const pending = this._pendingFocus;
      this._pendingFocus = null;
      requestAnimationFrame(() => this.#applyFocusOnNode(pending.nodeId, pending.opts));
    }
  }

  _onClose(options) {
    super._onClose(options);
    for (const [name, id] of this._hooks) Hooks.off(name, id);
    this._hooks = [];
    this.#saveView();
    this._windowAbort?.abort();
    this._windowAbort = null;
    this._presenceAbort?.abort();
    this._presenceAbort = null;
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
    r.addEventListener("linkmodechange", e => {
      this.linkMode = !!e.detail.active;
      this.render({ parts: ["toolbar"] });
    });
    r.addEventListener("cursormove", e => {
      this._lastCursorWorld = { x: e.detail.x, y: e.detail.y };
    });
    r.addEventListener("nodesmove", async e => {
      await recordedMoveNodes(this.page, e.detail.positions, e.detail.prevPositions);
    });
    r.addEventListener("nodeedit", e => {
      NodeEditor.open(this.page, { nodeId: e.detail.id });
    });
    r.addEventListener("nodelocktoggle", async e => {
      await recordedToggleLock(this.page, e.detail.id);
    });
    r.addEventListener("nodesdelete", async e => {
      await recordedDeleteNodes(this.page, e.detail.ids);
    });
    r.addEventListener("nodereveal", async e => {
      await recordedRevealNode(this.page, e.detail.id);
    });
    r.addEventListener("nodehide", async e => {
      await recordedHideNode(this.page, e.detail.id);
    });
    r.addEventListener("nodeopen", async e => {
      await openLinkedDocument(e.detail.uuid);
    });
    r.addEventListener("linkcreate", async e => {
      await recordedAddLink(this.page, {
        from: e.detail.from,
        to: e.detail.to,
        type: this.currentLinkType,
        hidden: this.canUseBackstage && this.hiddenMode
      });
    });
    r.addEventListener("linkedit", e => {
      LinkEditor.open(this.page, e.detail.id);
    });
    r.addEventListener("linkdelete", async e => {
      await recordedDeleteLink(this.page, e.detail.id);
    });
    r.addEventListener("zoneupdate", async e => {
      await recordedUpdateZone(this.page, e.detail.id, e.detail.patch, e.detail.prev);
    });
    r.addEventListener("zoneedit", async e => {
      await this.#editZoneDialog(e.detail.id);
    });
    r.addEventListener("zonelocktoggle", async e => {
      const z = this.page.system.zones?.[e.detail.id];
      if (z) await recordedUpdateZone(this.page, e.detail.id, { locked: !z.locked }, { locked: Boolean(z.locked) });
    });
    r.addEventListener("zonedelete", async e => {
      await recordedDeleteZone(this.page, e.detail.id);
    });
    r.addEventListener("dropdocument", async e => {
      await this.#onDrop(e.detail.event, e.detail.world);
    });
  }

  /** Enquadra e destaca um cartão público (usado quando o Mestre clica em "Mostrar aos jogadores"). */
  focusOnNode(nodeId, opts = {}) {
    if (!nodeId) return;
    if (!this.renderer) {
      this._pendingFocus = { nodeId, opts };
      return;
    }
    this.#applyFocusOnNode(nodeId, opts);
  }

  #applyFocusOnNode(nodeId, { pingBy = "", pingColor = "#e6b85c" } = {}) {
    if (!this.renderer) return;
    const node = this.page.system.nodes?.[nodeId];
    if (!node) return;
    this.renderer.fit([nodeId]);
    this.renderer.selectNode(nodeId);
    const m = cardMetricsOf(node.kind);
    this.renderer.showPing({
      x: node.x + m.width / 2,
      y: node.y + m.height / 2,
      nodeId,
      color: pingColor,
      name: pingBy
    });
  }

  #updateHistoryButtons() {
    const undoBtn = this.element?.querySelector('[data-action="undo"]');
    if (undoBtn) undoBtn.disabled = !this.history.canUndo;
    const redoBtn = this.element?.querySelector('[data-action="redo"]');
    if (redoBtn) redoBtn.disabled = !this.history.canRedo;
  }

  #bindWindowShortcuts(signal) {
    const el = this.element;
    if (!el) return;

    const isTypingTarget = target => {
      const tag = target?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable;
    };

    // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z para Desfazer e Refazer
    el.addEventListener("keydown", async event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (!this.page.isOwner || isTypingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        await this.history.undo();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
        await this.history.redo();
      }
    }, { signal });

    // Ctrl+V: colar imagem da área de transferência (faz upload automático e cria Polaroid)
    el.addEventListener("paste", async event => {
      if (isTypingTarget(event.target)) return;
      const files = extractImageFiles(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      const base = this._lastCursorWorld ?? this.renderer?.viewportCenter?.() ?? { x: 0, y: 0 };
      await this.#importImageFiles(files, base);
    }, { signal });
  }

  async #importImageFiles(files, world) {
    let offset = 0;
    for (const file of files) {
      const path = await uploadBoardImage(file);
      if (!path) continue;
      const card = { kind: "polaroid", img: path, caption: "", uuid: null };
      const pos = centeredCardPos(world.x + offset, world.y + offset, "polaroid");
      offset += 26;
      if (!this.page.isOwner) {
        NodeEditor.open(this.page, { kind: "polaroid", position: pos, suggest: true, initial: card });
        return;
      }
      const created = await recordedAddNode(this.page, {
        ...pos,
        ...card,
        hidden: this.canUseBackstage && this.hiddenMode
      });
      if (created) this.renderer?.select("node", created.id);
    }
  }

  async #onDrop(event, world) {
    // 1. Arquivos de imagem arrastados direto do computador do usuário
    const files = extractImageFiles(event.dataTransfer);
    if (files.length) {
      await this.#importImageFiles(files, world);
      return;
    }

    // 2. Documentos do Foundry (Ator, Item, Diário, Página, Cena)
    const dragData = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    let doc = null;
    if (dragData?.uuid) {
      doc = await fromUuid(dragData.uuid).catch(() => null);
    } else if (dragData?.type) {
      const cls = foundry.utils.getDocumentClass(dragData.type);
      doc = await cls?.fromDropData?.(dragData).catch(() => null);
    }

    let card = doc ? buildCardFromDocument(doc) : null;
    if (!card) {
      const uri = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain") || "";
      if (/\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i.test(uri.trim())) {
        card = { kind: "polaroid", img: uri.trim(), caption: "", uuid: null };
      }
    }
    if (!card) return;

    const kind = card.kind || "polaroid";
    const pos = centeredCardPos(world.x, world.y, kind);
    if (!this.page.isOwner) {
      // Jogador Observador: abre o editor em modo sugestão preenchido com o documento solto
      NodeEditor.open(this.page, { kind, position: pos, suggest: true, initial: card });
      return;
    }

    const created = await recordedAddNode(this.page, {
      ...pos,
      ...card,
      hidden: this.canUseBackstage && this.hiddenMode
    });
    if (created) this.renderer?.select("node", created.id);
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

  static async #onCreateBoard() {
    const esc = foundry.utils.escapeHTML;
    const isGM = game.user.isGM;
    const defaults = getSystemBoardDefaults();
    const players = isGM ? game.users.filter(u => !u.isGM) : [];
    const ownerOpts = players.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join("");
    const scopeField = isGM ? `
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.Board.FIELDS.scope.label")}</label>
        <div class="form-fields">
          <select name="scope">
            <option value="group">${game.i18n.localize("ALEM_DO_VEU.Scope.group")}</option>
            <option value="personal">${game.i18n.localize("ALEM_DO_VEU.Scope.personal")}</option>
          </select>
        </div>
      </div>
      ${players.length ? `
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.CreateBoard.Owner")}</label>
        <div class="form-fields">
          <select name="ownerId">
            <option value="${game.user.id}">${esc(game.user.name)}</option>
            ${ownerOpts}
          </select>
        </div>
      </div>` : ""}
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.CreateBoard.Template")}</label>
        <div class="form-fields">
          <select name="template">
            <option value="blank">${game.i18n.localize("ALEM_DO_VEU.CreateBoard.TemplateBlank")}</option>
            <option value="sample">${game.i18n.localize("ALEM_DO_VEU.CreateBoard.TemplateSample")}</option>
          </select>
        </div>
      </div>` : "";

    const presetField = isGM && defaults.presetLegend ? `
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.CreateBoard.UseSystemLegend")}</label>
        <div class="form-fields">
          <input type="checkbox" name="useSystemLegend" checked>
        </div>
      </div>` : "";

    const content = `
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.CreateBoard.Name")}</label>
        <div class="form-fields">
          <input type="text" name="name" placeholder="${esc(game.i18n.localize("ALEM_DO_VEU.CreateBoard.NamePlaceholder"))}" autofocus>
        </div>
      </div>
      ${scopeField}
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.Board.FIELDS.theme.label")}</label>
        <div class="form-fields">
          <select name="theme">
            <option value="cork" ${defaults.defaultTheme === "cork" ? "selected" : ""}>${game.i18n.localize("ALEM_DO_VEU.Theme.cork")}</option>
            <option value="kult" ${defaults.defaultTheme === "kult" ? "selected" : ""}>${game.i18n.localize("ALEM_DO_VEU.Theme.kult")}</option>
          </select>
        </div>
      </div>
      ${presetField}`;

    const result = await DialogV2.input({
      window: { title: game.i18n.localize("ALEM_DO_VEU.CreateBoard.Title"), icon: "fa-solid fa-plus" },
      content,
      ok: { label: game.i18n.localize("ALEM_DO_VEU.CreateBoard.Confirm") }
    });
    if (!result) return;

    let created = null;
    if (isGM) {
      if (result.template === "sample") {
        created = await createSampleBoard({
          name: result.name,
          scope: result.scope || "group",
          theme: result.theme || defaults.defaultTheme,
          ownerId: result.ownerId || game.user.id
        });
      } else {
        created = await createBoard({
          name: result.name,
          scope: result.scope || "group",
          theme: result.theme || defaults.defaultTheme,
          ownerId: result.ownerId || game.user.id,
          legend: result.useSystemLegend && defaults.presetLegend ? defaults.presetLegend : null
        });
      }
    } else {
      created = await requestCreatePersonalBoard({ name: result.name, theme: result.theme || defaults.defaultTheme });
    }
    if (created) {
      BoardApp.open(created);
      await this.close();
    }
  }

  static async #onRenameBoard() {
    if (!this.page.isOwner) return;
    const esc = foundry.utils.escapeHTML;
    const result = await DialogV2.input({
      window: { title: game.i18n.localize("ALEM_DO_VEU.BoardManage.RenameTitle"), icon: "fa-solid fa-pen-to-square" },
      content: `
        <div class="form-group">
          <label>${game.i18n.localize("ALEM_DO_VEU.BoardManage.RenameLabel")}</label>
          <div class="form-fields">
            <input type="text" name="name" value="${esc(this.page.name)}" autofocus>
          </div>
        </div>`,
      ok: { label: game.i18n.localize("ALEM_DO_VEU.BoardManage.RenameConfirm") }
    });
    if (result?.name) await renameBoard(this.page, result.name);
  }

  static async #onDeleteBoard() {
    if (!this.page.isOwner) return;
    const esc = foundry.utils.escapeHTML;
    const ok = await DialogV2.confirm({
      window: { title: game.i18n.localize("ALEM_DO_VEU.BoardManage.DeleteTitle"), icon: "fa-solid fa-trash-can" },
      content: `<p>${game.i18n.format("ALEM_DO_VEU.BoardManage.DeletePrompt", { board: `<strong>${esc(this.page.name)}</strong>` })}</p>`
    });
    if (!ok) return;
    const fallback = listBoards().find(p => p.uuid !== this.page.uuid) ?? null;
    await deleteBoard(this.page);
    if (fallback) BoardApp.open(fallback);
  }

  async #zoneDialog({ title, label = "", color = DEFAULT_ZONE_COLOR, locked = false, showLock = false, okLabel }) {
    const esc = foundry.utils.escapeHTML;
    const currentColor = String(color || DEFAULT_ZONE_COLOR);
    const colorOpts = ZONE_COLORS.map(c =>
      `<option value="${c}" ${c.toLowerCase() === currentColor.toLowerCase() ? "selected" : ""}>${c}</option>`
    ).join("");
    const lockField = showLock ? `
      <div class="form-group">
        <label>${game.i18n.localize("ALEM_DO_VEU.Zone.Locked")}</label>
        <div class="form-fields"><input type="checkbox" name="locked" ${locked ? "checked" : ""}></div>
      </div>` : "";
    return DialogV2.input({
      window: { title, icon: "fa-solid fa-object-group" },
      content: `
        <div class="form-group">
          <label>${game.i18n.localize("ALEM_DO_VEU.Zone.Label")}</label>
          <div class="form-fields">
            <input type="text" name="label" value="${esc(label)}" placeholder="${esc(game.i18n.localize("ALEM_DO_VEU.Zone.LabelPlaceholder"))}" autofocus>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("ALEM_DO_VEU.Zone.Color")}</label>
          <div class="form-fields">
            <input type="color" name="color" value="${esc(currentColor)}" list="adv-zone-colors">
            <datalist id="adv-zone-colors">${colorOpts}</datalist>
          </div>
        </div>
        ${lockField}`,
      ok: { label: okLabel }
    });
  }

  static async #onAddZone() {
    if (!this.page.isOwner || !this.renderer) return;
    const result = await this.#zoneDialog({
      title: game.i18n.localize("ALEM_DO_VEU.Zone.CreateTitle"),
      okLabel: game.i18n.localize("ALEM_DO_VEU.Zone.ConfirmCreate")
    });
    if (!result) return;

    const sel = this.renderer.selection;
    let rect;
    if (sel.kind === "node" && sel.ids.length) {
      const merged = this.mergedData();
      const selectedNodes = sel.ids.map(id => merged.nodes[id]).filter(Boolean);
      rect = zoneRectForNodes(selectedNodes);
    } else {
      const c = this.renderer.viewportCenter();
      rect = { x: Math.round(c.x - 210), y: Math.round(c.y - 150), width: 420, height: 300 };
    }
    await recordedAddZone(this.page, {
      ...rect,
      label: result.label || game.i18n.localize("ALEM_DO_VEU.Zone.Untitled"),
      color: result.color || DEFAULT_ZONE_COLOR
    });
  }

  async #editZoneDialog(zoneId) {
    const z = this.page.system.zones?.[zoneId];
    if (!z || !this.page.isOwner) return;
    const result = await this.#zoneDialog({
      title: game.i18n.localize("ALEM_DO_VEU.Zone.EditTitle"),
      label: z.label,
      color: String(z.color || DEFAULT_ZONE_COLOR),
      locked: Boolean(z.locked),
      showLock: true,
      okLabel: game.i18n.localize("ALEM_DO_VEU.Zone.ConfirmSave")
    });
    if (!result) return;
    await recordedUpdateZone(this.page, zoneId, {
      label: result.label ?? "",
      color: result.color || DEFAULT_ZONE_COLOR,
      locked: Boolean(result.locked)
    });
  }

  static #onAddCard(event, target) {
    if (!this.page.isOwner || !this.renderer) return;
    const kind = target?.dataset?.kind || "polaroid";
    const center = this.renderer.viewportCenter();
    NodeEditor.open(this.page, {
      kind,
      position: centeredCardPos(center.x, center.y, kind),
      hidden: this.canUseBackstage && this.hiddenMode
    });
  }

  static #onSuggestPolaroid() {
    if (!this.renderer) return;
    const center = this.renderer.viewportCenter();
    NodeEditor.open(this.page, {
      kind: "polaroid",
      position: centeredCardPos(center.x, center.y, "polaroid"),
      suggest: true
    });
  }

  static #onToggleHiddenMode() {
    if (!this.canUseBackstage) return;
    this.hiddenMode = !this.hiddenMode;
    if (this.hiddenMode && !this.showBackstage) {
      this.showBackstage = true;
      this.renderer?.sync(this.mergedData());
    }
    this.render({ parts: ["toolbar"] });
  }

  static #onToggleBackstageVisible() {
    if (!this.canUseBackstage) return;
    this.showBackstage = !this.showBackstage;
    this.renderer?.sync(this.mergedData());
    this.render({ parts: ["toolbar"] });
  }

  static async #onRevealAll() {
    if (!this.canUseBackstage) return;
    const merged = this.mergedData();
    const ok = await DialogV2.confirm({
      window: { title: game.i18n.localize("ALEM_DO_VEU.Backstage.RevealAllTitle"), icon: "fa-solid fa-eye" },
      content: `<p>${game.i18n.format("ALEM_DO_VEU.Backstage.RevealAllPrompt", {
        nodes: merged.hiddenNodeCount,
        links: merged.hiddenLinkCount
      })}</p>`
    });
    if (ok) await revealAllBackstage(this.page);
  }

  static async #onToggleTheme() {
    if (!this.page.isOwner) return;
    await setTheme(this.page, this.page.system.theme === "kult" ? "cork" : "kult");
  }

  static async #onShowPlayers() {
    if (!game.user.isGM || this.page.system.scope === "backstage") return;
    // Se houver 1 cartão PÚBLICO selecionado, foca nele; nunca envia id de cartão oculto
    const sel = this.renderer?.selection;
    const focusNodeId = (sel?.kind === "node" && sel.ids.length === 1 && sel.id in this.page.system.nodes)
      ? sel.id
      : null;
    boardSocket.emitShowBoard(this.page.uuid, focusNodeId);
    ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Notify.ShownToPlayers", { board: this.page.name }));
  }

  static async #onUndo() {
    if (!this.page.isOwner) return;
    await this.history.undo();
  }

  static async #onRedo() {
    if (!this.page.isOwner) return;
    await this.history.redo();
  }

  static async #onProjectScene() {
    if (!game.user.isGM || !canvas?.scene) return;
    await promptProjectBoard(canvas.scene, this.page);
  }

  static #onToggleLinkMode() {
    if (!this.page.isOwner || !this.interaction) return;
    this.interaction.setLinkMode(!this.interaction.linkMode);
  }

  static #onToggleFocus() {
    this.focusMode = !this.focusMode;
    this.renderer?.setFocusMode(this.focusMode);
    this.render({ parts: ["toolbar"] });
  }

  static async #onExportPng() {
    const res = await exportBoardToPng(this.page.system, this.page.name);
    if (res) ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Notify.ExportedPng", { file: res.filename }));
  }

  static #onEditSelected() {
    if (!this.page.isOwner || !this.renderer) return;
    const sel = this.renderer.selection;
    if (sel.kind === "node" && sel.ids.length === 1) NodeEditor.open(this.page, { nodeId: sel.id });
    else if (sel.kind === "link" && sel.id) LinkEditor.open(this.page, sel.id);
  }

  static async #onDeleteSelected() {
    if (!this.page.isOwner || !this.renderer) return;
    const sel = this.renderer.selection;
    if (sel.kind === "node" && sel.ids.length) await recordedDeleteNodes(this.page, sel.ids);
    else if (sel.kind === "link" && sel.id) await recordedDeleteLink(this.page, sel.id);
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
