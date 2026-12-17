/**
 * Desenha um quadro (cartões em DOM + fios em SVG + rótulos + presença + seleção múltipla)
 * dentro de um contêiner qualquer (BoardApp na janela ou ProjectionOverlay na cena).
 *
 * Tipos de cartão: polaroid, note (post-it), clipping (recorte), question (pergunta/hipótese).
 */
import { cardMetricsOf, DEFAULT_NOTE_COLOR, DEFAULT_QUESTION_COLOR, DEFAULT_ZONE_COLOR } from "../constants.mjs";
import { connectedNeighborhood, matchBoardSearch, resolveStampVisual } from "../data/board-ops.mjs";
import { dashArray, pinPoint, stringMidpoint, stringPath } from "./strings.mjs";
import { clampZoom, fitView, nodesBounds, wheelFactor, zoomAt } from "./viewport.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLACEHOLDER = "icons/svg/mystery-man.svg";

export class BoardRenderer extends EventTarget {
  constructor(stage, { panZoom = true, editable = false, canHide = false, allowDrop = false, labels = {} } = {}) {
    super();
    this.stage = stage;
    this.editable = editable;
    this.canHide = canHide;
    this.allowDrop = allowDrop || editable;
    this.labels = {
      link: labels.link ?? "Ligar fio",
      lock: labels.lock ?? "Travar / destravar cartão",
      edit: labels.edit ?? "Editar",
      open: labels.open ?? "Abrir documento",
      remove: labels.remove ?? "Excluir",
      reveal: labels.reveal ?? "Revelar",
      hide: labels.hide ?? "Ocultar",
      ping: labels.ping ?? "Apontar (ping)",
      hiddenBadge: labels.hiddenBadge ?? "Oculto",
      lockedBadge: labels.lockedBadge ?? "Travado no lugar",
      zoneUntitled: labels.zoneUntitled ?? "Área",
      pinHint: labels.pinHint ?? "Clique ou arraste até outro cartão para ligar um fio"
    };
    this.view = { x: 0, y: 0, zoom: 1 };
    this.data = null;
    /** @type {Set<string>} */
    this.selectedNodeIds = new Set();
    /** @type {string|null} */
    this.selectedLinkId = null;
    this.searchQuery = "";
    this.focusMode = false;
    /** Posições temporárias durante arrasto (sem mutar this.data). */
    this.livePositions = new Map();
    /** @type {Map<string, HTMLElement>} */
    this.nodeEls = new Map();
    /** @type {Map<string, HTMLElement>} */
    this.zoneEls = new Map();
    /** @type {Map<string, { group: SVGGElement, hit: SVGPathElement, line: SVGPathElement, labelEl: HTMLElement|null }>} */
    this.linkEls = new Map();
    /** @type {Map<string, { el: HTMLElement, timer: any }>} */
    this.cursors = new Map();
    /** @type {Map<string, { nodeId: string, badgeEl: HTMLElement, timer: any }>} */
    this.holds = new Map();
    /** @type {Set<string>} */
    this._pendingReveals = new Set();
    /** @type {Set<any>} */
    this._timers = new Set();
    this.#build();
    if (panZoom) this.#bindPanZoom();
  }

  get doc() {
    return this.stage.ownerDocument;
  }

  /** Compatível com seleção simples e múltipla. */
  get selection() {
    if (this.selectedNodeIds.size) {
      const ids = [...this.selectedNodeIds];
      return { kind: "node", id: ids[0], ids };
    }
    if (this.selectedLinkId) {
      return { kind: "link", id: this.selectedLinkId, ids: [this.selectedLinkId] };
    }
    return { kind: null, id: null, ids: [] };
  }

  setEditable(editable, { canHide = this.canHide, allowDrop = this.allowDrop } = {}) {
    this.editable = !!editable;
    this.canHide = !!canHide;
    this.allowDrop = !!(allowDrop || editable);
    this.stage.classList.toggle("adv-editable", this.editable);
    this.stage.classList.toggle("adv-can-hide", this.canHide);
  }

  #build() {
    const d = this.doc;
    this.stage.classList.add("adv-stage");
    this.stage.classList.toggle("adv-editable", this.editable);
    this.stage.classList.toggle("adv-can-hide", this.canHide);
    this.world = d.createElement("div");
    this.world.className = "adv-world";
    this.zonesLayer = d.createElement("div");
    this.zonesLayer.className = "adv-zones";
    this.nodesLayer = d.createElement("div");
    this.nodesLayer.className = "adv-nodes";
    this.svg = d.createElementNS(SVG_NS, "svg");
    this.svg.classList.add("adv-strings");
    this.previewPath = d.createElementNS(SVG_NS, "path");
    this.previewPath.classList.add("adv-string", "adv-string-preview");
    this.previewPath.hidden = true;
    this.svg.append(this.previewPath);
    this.labelsLayer = d.createElement("div");
    this.labelsLayer.className = "adv-link-labels";
    this.presenceLayer = d.createElement("div");
    this.presenceLayer.className = "adv-presence";
    this.marqueeEl = d.createElement("div");
    this.marqueeEl.className = "adv-marquee";
    this.marqueeEl.hidden = true;
    this.world.append(this.zonesLayer, this.nodesLayer, this.svg, this.labelsLayer, this.presenceLayer, this.marqueeEl);
    this.stage.replaceChildren(this.world);
    this.applyView();
  }

  /* ---------------------------------------- */
  /*  Vista                                    */
  /* ---------------------------------------- */

  setView(view, { emit = true } = {}) {
    this.view = { x: view.x, y: view.y, zoom: clampZoom(view.zoom) };
    this.applyView();
    if (emit) this.dispatchEvent(new CustomEvent("viewchange", { detail: { ...this.view } }));
  }

  applyView() {
    const { x, y, zoom } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    this.stage.style.setProperty("--adv-zoom", String(zoom));
    this.stage.style.setProperty("--adv-px", `${x}px`);
    this.stage.style.setProperty("--adv-py", `${y}px`);
  }

  zoomBy(factor) {
    const { width, height } = this.stage.getBoundingClientRect();
    this.setView(zoomAt(this.view, width / 2, height / 2, factor));
  }

  viewportCenter() {
    const { width, height } = this.stage.getBoundingClientRect();
    return {
      x: (width / 2 - this.view.x) / this.view.zoom,
      y: (height / 2 - this.view.y) / this.view.zoom
    };
  }

  /** Enquadra todos os cartões (ou um subconjunto de ids). */
  fit(nodeIds = null) {
    const { width, height } = this.stage.getBoundingClientRect();
    let nodes = [];
    if (this.data) {
      if (nodeIds && nodeIds.length) {
        nodes = nodeIds.map(id => this.data.nodes[id]).filter(Boolean);
      } else {
        nodes = Object.values(this.data.nodes);
      }
    }
    this.setView(fitView(nodesBounds(nodes), width, height));
  }

  #bindPanZoom() {
    const stage = this.stage;
    let drag = null;

    stage.addEventListener("pointerdown", event => {
      const onInteractive = event.target.closest?.(".adv-node, .adv-string-group, .adv-link-label, .adv-zone-header, .adv-zone-resize");
      // Shift + botão esquerdo no fundo vazio é reservado para a caixa de seleção múltipla (marquee).
      const pan = (event.button === 1) || (event.button === 0 && !onInteractive && !event.shiftKey);
      if (!pan) return;
      event.preventDefault();
      drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, vx: this.view.x, vy: this.view.y };
      stage.setPointerCapture(event.pointerId);
      stage.classList.add("adv-panning");
    });

    stage.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.id) return;
      this.setView({ x: drag.vx + event.clientX - drag.sx, y: drag.vy + event.clientY - drag.sy, zoom: this.view.zoom }, { emit: false });
    });

    const end = event => {
      if (!drag || event.pointerId !== drag.id) return;
      drag = null;
      stage.classList.remove("adv-panning");
      if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
      this.dispatchEvent(new CustomEvent("viewchange", { detail: { ...this.view } }));
    };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);

    stage.addEventListener("wheel", event => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      this.setView(zoomAt(this.view, event.clientX - rect.left, event.clientY - rect.top, wheelFactor(event.deltaY, event.deltaMode)));
    }, { passive: false });

    stage.addEventListener("mousedown", event => { if (event.button === 1) event.preventDefault(); });
  }

  /* ---------------------------------------- */
  /*  Seleção múltipla, busca e foco          */
  /* ---------------------------------------- */

  select(kind, id) {
    if (kind === "node" && id) return this.selectNodes([id]);
    if (kind === "link" && id) return this.selectLink(id);
    this.clearSelection();
  }

  selectNode(id, { toggle = false, additive = false } = {}) {
    if (!id) return this.clearSelection();
    this.selectedLinkId = null;
    if (toggle) {
      if (this.selectedNodeIds.has(id)) this.selectedNodeIds.delete(id);
      else this.selectedNodeIds.add(id);
    } else if (additive) {
      this.selectedNodeIds.add(id);
    } else {
      this.selectedNodeIds = new Set([id]);
    }
    this.#applySelectionDOM();
  }

  selectNodes(ids) {
    this.selectedLinkId = null;
    this.selectedNodeIds = new Set((ids ?? []).filter(id => this.nodeEls.has(id) || (this.data && id in this.data.nodes)));
    this.#applySelectionDOM();
  }

  selectLink(id) {
    this.selectedNodeIds.clear();
    this.selectedLinkId = id || null;
    this.#applySelectionDOM();
  }

  clearSelection() {
    if (!this.selectedNodeIds.size && !this.selectedLinkId) return;
    this.selectedNodeIds.clear();
    this.selectedLinkId = null;
    this.#applySelectionDOM();
  }

  #applySelectionDOM() {
    for (const [id, el] of this.nodeEls) {
      el.classList.toggle("adv-selected", this.selectedNodeIds.has(id));
    }
    for (const [id, entry] of this.linkEls) {
      const active = this.selectedLinkId === id;
      entry.group.classList.toggle("adv-selected", active);
      entry.labelEl?.classList.toggle("adv-selected", active);
    }
    this.applyHighlights();
    this.dispatchEvent(new CustomEvent("selectionchange", { detail: this.selection }));
  }

  setSearchQuery(query) {
    this.searchQuery = String(query ?? "");
    return this.applyHighlights();
  }

  setFocusMode(enabled) {
    this.focusMode = !!enabled;
    return this.applyHighlights();
  }

  /**
   * Aplica destaque de busca e modo Focar (esmaece o que não bate com a busca
   * ou o que não está ligado ao cartão selecionado).
   * @returns {{ matchNodeIds: string[] }}
   */
  applyHighlights() {
    const query = this.searchQuery.trim();
    let keepNodes = null;
    let keepLinks = null;
    let searchNodeIds = new Set();

    if (query && this.data) {
      const m = matchBoardSearch(this.data.nodes, this.data.links, query);
      searchNodeIds = m.nodeIds;
      keepNodes = m.nodeIds;
      keepLinks = m.linkIds;
    }

    if (this.focusMode && this.selectedNodeIds.size && this.data) {
      const nb = connectedNeighborhood(this.selectedNodeIds, this.data.links);
      if (keepNodes) {
        keepNodes = new Set([...keepNodes].filter(id => nb.nodeIds.has(id)));
        keepLinks = new Set([...keepLinks].filter(id => nb.linkIds.has(id)));
      } else {
        keepNodes = nb.nodeIds;
        keepLinks = nb.linkIds;
      }
    }

    for (const [id, el] of this.nodeEls) {
      el.classList.toggle("adv-search-match", query.length > 0 && searchNodeIds.has(id));
      el.classList.toggle("adv-dimmed", keepNodes !== null && !keepNodes.has(id));
    }
    for (const [id, entry] of this.linkEls) {
      const dim = keepLinks !== null && !keepLinks.has(id);
      entry.group.classList.toggle("adv-dimmed", dim);
      entry.labelEl?.classList.toggle("adv-dimmed", dim);
    }
    return { matchNodeIds: [...searchNodeIds] };
  }

  setMarquee(rect) {
    const x = Math.min(rect.x1, rect.x2);
    const y = Math.min(rect.y1, rect.y2);
    const w = Math.abs(rect.x2 - rect.x1);
    const h = Math.abs(rect.y2 - rect.y1);
    this.marqueeEl.style.left = `${x}px`;
    this.marqueeEl.style.top = `${y}px`;
    this.marqueeEl.style.width = `${w}px`;
    this.marqueeEl.style.height = `${h}px`;
    this.marqueeEl.hidden = false;
  }

  clearMarquee() {
    this.marqueeEl.hidden = true;
  }

  /* ---------------------------------------- */
  /*  Posições ao vivo e fio de prévia        */
  /* ---------------------------------------- */

  setNodePosition(id, x, y) {
    this.setNodesPositions({ [id]: { x, y } });
  }

  /** Move um ou vários cartões na tela (60fps durante arrasto) e atualiza os fios ligados. */
  setNodesPositions(positions) {
    const touched = new Set();
    for (const [id, pos] of Object.entries(positions)) {
      const el = this.nodeEls.get(id);
      if (!el) continue;
      this.livePositions.set(id, { x: pos.x, y: pos.y });
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
      touched.add(id);
    }
    if (touched.size) this.#refreshConnectedLinks(touched);
  }

  clearLivePositions() {
    this.livePositions.clear();
  }

  getNodePosition(id) {
    const live = this.livePositions.get(id);
    if (live) return live;
    const node = this.data?.nodes?.[id];
    return node ? { x: node.x, y: node.y } : null;
  }

  /** Retorna nó com posição efetiva (para calcular `pinPoint` com `node.kind`). */
  #effectiveNode(id) {
    const node = this.data?.nodes?.[id];
    if (!node) return null;
    const live = this.livePositions.get(id);
    return live ? { ...node, x: live.x, y: live.y } : node;
  }

  setPreviewLink(fromId, targetPoint, style = {}) {
    const fromNode = this.#effectiveNode(fromId);
    if (!fromNode) return;
    const a = pinPoint(fromNode);
    this.previewPath.setAttribute("d", stringPath(a, targetPoint));
    this.previewPath.style.setProperty("--adv-string", String(style.color || "#b3121b"));
    const dash = dashArray(style.dash || "solid");
    if (dash) this.previewPath.setAttribute("stroke-dasharray", dash);
    else this.previewPath.removeAttribute("stroke-dasharray");
    this.previewPath.hidden = false;
  }

  clearPreviewLink() {
    this.previewPath.hidden = true;
    this.previewPath.removeAttribute("d");
  }

  /** Destaca visualmente o cartão de origem enquanto o usuário escolhe o destino do fio. */
  setLinkSource(nodeId = null) {
    for (const [id, el] of this.nodeEls) {
      el.classList.toggle("adv-link-source", id === nodeId);
    }
  }

  /** Alterna a classe visual do Modo Fio no palco. */
  setLinkMode(active) {
    this.stage.classList.toggle("adv-link-mode", !!active);
  }

  /* ---------------------------------------- */
  /*  Conteúdo                                 */
  /* ---------------------------------------- */

  sync(data) {
    this.data = data;
    this.livePositions.clear();
    this.stage.dataset.theme = data.theme;

    const seen = new Set();
    let selectionChanged = false;
    for (const [id, node] of Object.entries(data.nodes)) {
      seen.add(id);
      const kind = node.kind || "polaroid";
      let el = this.nodeEls.get(id);
      if (el && el.dataset.kind !== kind) {
        el.remove();
        el = null;
      }
      if (!el) {
        el = this.#createNode(id, kind);
        this.nodeEls.set(id, el);
        this.nodesLayer.append(el);
      }
      this.#updateNode(el, node);
      if (this._pendingReveals.delete(id)) {
        this.#triggerRevealClass(el);
      }
    }
    for (const [id, el] of this.nodeEls) {
      if (!seen.has(id)) {
        el.remove();
        this.nodeEls.delete(id);
        if (this.selectedNodeIds.delete(id)) selectionChanged = true;
      }
    }
    if (this.#syncLinks(data)) selectionChanged = true;
    this.#syncZones(data);
    this.applyHighlights();
    if (selectionChanged) this.dispatchEvent(new CustomEvent("selectionchange", { detail: this.selection }));
  }

  #syncZones(data) {
    const zones = data?.zones ?? {};
    const seen = new Set();
    for (const [id, zone] of Object.entries(zones)) {
      seen.add(id);
      let el = this.zoneEls.get(id);
      if (!el) {
        el = this.#createZone(id);
        this.zoneEls.set(id, el);
        this.zonesLayer.append(el);
      }
      this.#updateZone(el, zone);
    }
    for (const [id, el] of this.zoneEls) {
      if (!seen.has(id)) {
        el.remove();
        this.zoneEls.delete(id);
      }
    }
  }

  #createZone(id) {
    const d = this.doc;
    const el = d.createElement("section");
    el.className = "adv-zone";
    el.dataset.zoneId = id;

    const header = d.createElement("header");
    header.className = "adv-zone-header";
    const labelEl = d.createElement("span");
    labelEl.className = "adv-zone-label";
    const lockIcon = d.createElement("i");
    lockIcon.className = "fa-solid fa-lock adv-zone-lock-icon";

    const actions = d.createElement("div");
    actions.className = "adv-zone-actions";
    const mkBtn = (action, icon, title) => {
      const btn = d.createElement("button");
      btn.type = "button";
      btn.className = `adv-zone-btn adv-zone-btn-${action}`;
      btn.dataset.zoneAction = action;
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.innerHTML = `<i class="${icon}"></i>`;
      return btn;
    };
    actions.append(
      mkBtn("edit", "fa-solid fa-pen", this.labels.edit),
      mkBtn("lock", "fa-solid fa-lock", this.labels.lock),
      mkBtn("delete", "fa-solid fa-trash", this.labels.remove)
    );
    header.append(lockIcon, labelEl, actions);

    const resize = d.createElement("div");
    resize.className = "adv-zone-resize";

    el.append(header, resize);
    return el;
  }

  #updateZone(el, zone) {
    el.style.left = `${zone.x}px`;
    el.style.top = `${zone.y}px`;
    el.style.width = `${zone.width}px`;
    el.style.height = `${zone.height}px`;
    el.style.setProperty("--adv-zone-color", String(zone.color || DEFAULT_ZONE_COLOR));
    el.classList.toggle("adv-zone-locked", !!zone.locked);
    const labelEl = el.querySelector(".adv-zone-label");
    labelEl.textContent = zone.label || this.labels.zoneUntitled;
    const lockBtnIcon = el.querySelector(".adv-zone-btn-lock i");
    if (lockBtnIcon) lockBtnIcon.className = zone.locked ? "fa-solid fa-lock-open" : "fa-solid fa-lock";
  }

  #createNode(id, kind) {
    const d = this.doc;
    const el = d.createElement("figure");
    el.className = `adv-node adv-${kind}`;
    el.dataset.nodeId = id;
    el.dataset.kind = kind;

    const pin = d.createElement("span");
    pin.className = "adv-pin";
    pin.title = this.labels.pinHint;

    const actions = d.createElement("div");
    actions.className = "adv-card-actions";
    actions.append(
      this.#makeCardBtn("link", "fa-solid fa-diagram-project", this.labels.link),
      this.#makeCardBtn("ping", "fa-solid fa-bullseye", this.labels.ping),
      this.#makeCardBtn("lock", "fa-solid fa-lock", this.labels.lock),
      this.#makeCardBtn("reveal", "fa-solid fa-eye", this.labels.reveal),
      this.#makeCardBtn("hide", "fa-solid fa-eye-slash", this.labels.hide),
      this.#makeCardBtn("open", "fa-solid fa-up-right-from-square", this.labels.open),
      this.#makeCardBtn("edit", "fa-solid fa-pen", this.labels.edit),
      this.#makeCardBtn("delete", "fa-solid fa-trash", this.labels.remove)
    );

    const hiddenTag = d.createElement("span");
    hiddenTag.className = "adv-hidden-tag";
    hiddenTag.innerHTML = `<i class="fa-solid fa-eye-slash"></i>`;
    hiddenTag.title = this.labels.hiddenBadge;

    const lockTag = d.createElement("span");
    lockTag.className = "adv-lock-tag";
    lockTag.innerHTML = `<i class="fa-solid fa-lock"></i>`;
    lockTag.title = this.labels.lockedBadge;

    const stampEl = d.createElement("span");
    stampEl.className = "adv-stamp";
    stampEl.hidden = true;

    el.append(pin, hiddenTag, lockTag, actions, stampEl);

    if (kind === "polaroid") {
      const photo = d.createElement("div");
      photo.className = "adv-photo";
      const img = d.createElement("img");
      img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.alt = "";
      img.addEventListener("error", () => {
        if (!img.src.endsWith(PLACEHOLDER)) { img.src = PLACEHOLDER; el.classList.add("adv-missing"); }
      });
      photo.append(img);
      const caption = d.createElement("figcaption");
      el.append(photo, caption);
    } else if (kind === "note") {
      const title = d.createElement("div");
      title.className = "adv-note-title";
      const body = d.createElement("div");
      body.className = "adv-note-body";
      el.append(title, body);
    } else if (kind === "clipping") {
      const head = d.createElement("div");
      head.className = "adv-clipping-head";
      const bodyWrap = d.createElement("div");
      bodyWrap.className = "adv-clipping-main";
      const thumb = d.createElement("img");
      thumb.className = "adv-clipping-thumb";
      thumb.loading = "lazy";
      thumb.draggable = false;
      thumb.hidden = true;
      const body = d.createElement("div");
      body.className = "adv-clipping-body";
      bodyWrap.append(thumb, body);
      el.append(head, bodyWrap);
    } else if (kind === "question") {
      const mark = d.createElement("div");
      mark.className = "adv-question-mark";
      mark.textContent = "?";
      const title = d.createElement("div");
      title.className = "adv-question-title";
      const body = d.createElement("div");
      body.className = "adv-question-body";
      el.append(mark, title, body);
    }

    return el;
  }

  #makeCardBtn(action, iconClass, title) {
    const d = this.doc;
    const btn = d.createElement("button");
    btn.type = "button";
    btn.className = `adv-card-btn adv-card-btn-${action}`;
    btn.dataset.cardAction = action;
    btn.title = title;
    btn.setAttribute("aria-label", title);
    const icon = d.createElement("i");
    icon.className = iconClass;
    btn.append(icon);
    return btn;
  }

  #updateNode(el, node) {
    const kind = node.kind || "polaroid";
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.setProperty("--adv-rot", `${node.rotation}deg`);
    el.style.setProperty("--adv-pin", String(node.pin || "#b3121b"));
    el.classList.toggle("adv-linked-doc", !!node.uuid);
    el.classList.toggle("adv-hidden", !!node.hidden);
    el.classList.toggle("adv-locked", !!node.locked);
    el.classList.toggle("adv-selected", this.selectedNodeIds.has(el.dataset.nodeId));
    if (node.uuid) el.dataset.uuid = node.uuid;
    else delete el.dataset.uuid;

    const lockBtnIcon = el.querySelector(".adv-card-btn-lock i");
    if (lockBtnIcon) lockBtnIcon.className = node.locked ? "fa-solid fa-lock-open" : "fa-solid fa-lock";

    const stampEl = el.querySelector(".adv-stamp");
    if (stampEl) {
      const i18n = globalThis.game?.i18n;
      const stamp = resolveStampVisual(node.stamp, (k, fb) => (i18n?.has?.(k) ? i18n.localize(k) : fb));
      if (stamp) {
        stampEl.textContent = stamp.label;
        stampEl.style.setProperty("--adv-stamp-color", stamp.color);
        stampEl.hidden = false;
      } else {
        stampEl.hidden = true;
      }
    }

    if (kind === "polaroid") {
      const img = el.querySelector(".adv-photo img");
      const src = node.img || PLACEHOLDER;
      if (img.getAttribute("src") !== src) {
        el.classList.remove("adv-missing");
        img.src = src;
      }
      img.alt = node.caption;
      const caption = el.querySelector("figcaption");
      if (caption.textContent !== node.caption) caption.textContent = node.caption;
    } else if (kind === "note") {
      el.style.setProperty("--adv-note-bg", String(node.color || DEFAULT_NOTE_COLOR));
      const title = el.querySelector(".adv-note-title");
      const body = el.querySelector(".adv-note-body");
      title.textContent = node.caption;
      title.hidden = !node.caption;
      body.textContent = node.body || "";
    } else if (kind === "clipping") {
      el.querySelector(".adv-clipping-head").textContent = node.caption;
      el.querySelector(".adv-clipping-body").textContent = node.body || "";
      const thumb = el.querySelector(".adv-clipping-thumb");
      if (node.img) {
        if (thumb.getAttribute("src") !== node.img) thumb.src = node.img;
        thumb.hidden = false;
      } else {
        thumb.hidden = true;
      }
    } else if (kind === "question") {
      el.style.setProperty("--adv-question-accent", String(node.color || DEFAULT_QUESTION_COLOR));
      el.querySelector(".adv-question-title").textContent = node.caption || "?";
      const body = el.querySelector(".adv-question-body");
      body.textContent = node.body || "";
      body.hidden = !node.body;
    }
  }

  #syncLinks(data) {
    const seen = new Set();
    let selectionChanged = false;
    for (const [id, link] of Object.entries(data.links)) {
      const a = this.#effectiveNode(link.from);
      const b = this.#effectiveNode(link.to);
      if (!a || !b || link.from === link.to) continue;
      seen.add(id);
      let entry = this.linkEls.get(id);
      if (!entry) {
        entry = this.#createLink(id);
        this.linkEls.set(id, entry);
        this.svg.insertBefore(entry.group, this.previewPath);
      }
      this.#updateLink(id, entry, link, data);
    }
    for (const [id, entry] of this.linkEls) {
      if (!seen.has(id)) {
        entry.group.remove();
        entry.labelEl?.remove();
        this.linkEls.delete(id);
        if (this.selectedLinkId === id) {
          this.selectedLinkId = null;
          selectionChanged = true;
        }
      }
    }
    return selectionChanged;
  }

  #createLink(id) {
    const d = this.doc;
    const group = d.createElementNS(SVG_NS, "g");
    group.classList.add("adv-string-group");
    group.dataset.linkId = id;
    const hit = d.createElementNS(SVG_NS, "path");
    hit.classList.add("adv-string-hit");
    const line = d.createElementNS(SVG_NS, "path");
    line.classList.add("adv-string");
    line.dataset.linkId = id;
    group.append(hit, line);
    return { group, hit, line, labelEl: null };
  }

  #updateLink(id, entry, link, data) {
    const nodeA = this.#effectiveNode(link.from);
    const nodeB = this.#effectiveNode(link.to);
    if (!nodeA || !nodeB) return;
    const a = pinPoint(nodeA);
    const b = pinPoint(nodeB);
    const dAttr = stringPath(a, b);
    const style = data.legend[link.type] ?? Object.values(data.legend)[0] ?? { color: "#b3121b", dash: "solid" };

    entry.group.classList.toggle("adv-hidden", !!link.hidden);
    entry.group.classList.toggle("adv-selected", this.selectedLinkId === id);
    entry.hit.setAttribute("d", dAttr);
    entry.line.setAttribute("d", dAttr);
    entry.line.style.setProperty("--adv-string", String(style.color || "#b3121b"));
    entry.line.dataset.type = link.type;
    const dash = dashArray(style.dash);
    if (dash) entry.line.setAttribute("stroke-dasharray", dash);
    else entry.line.removeAttribute("stroke-dasharray");

    if (link.label) {
      if (!entry.labelEl) {
        const el = this.doc.createElement("span");
        el.className = "adv-link-label";
        el.dataset.linkId = id;
        this.labelsLayer.append(el);
        entry.labelEl = el;
      }
      const mid = stringMidpoint(a, b);
      entry.labelEl.textContent = link.label;
      entry.labelEl.style.left = `${mid.x}px`;
      entry.labelEl.style.top = `${mid.y}px`;
      entry.labelEl.style.setProperty("--adv-string", String(style.color || "#b3121b"));
      entry.labelEl.classList.toggle("adv-hidden", !!link.hidden);
      entry.labelEl.classList.toggle("adv-selected", this.selectedLinkId === id);
    } else if (entry.labelEl) {
      entry.labelEl.remove();
      entry.labelEl = null;
    }
  }

  #refreshConnectedLinks(touchedNodeIds) {
    if (!this.data) return;
    for (const [id, link] of Object.entries(this.data.links)) {
      if (!touchedNodeIds.has(link.from) && !touchedNodeIds.has(link.to)) continue;
      const entry = this.linkEls.get(id);
      if (entry) this.#updateLink(id, entry, link, this.data);
    }
  }

  /* ---------------------------------------- */
  /*  Presença ao vivo, ping e revelação      */
  /* ---------------------------------------- */

  #trackTimer(fn, ms) {
    const t = setTimeout(() => { this._timers.delete(t); fn(); }, ms);
    this._timers.add(t);
    return t;
  }

  setRemoteCursor(userId, { name = "", color = "#e6b85c", x = 0, y = 0 } = {}) {
    if (!userId || !this.presenceLayer) return;
    let entry = this.cursors.get(userId);
    if (!entry) {
      const d = this.doc;
      const el = d.createElement("div");
      el.className = "adv-remote-cursor";
      el.dataset.userId = userId;
      const dot = d.createElement("span");
      dot.className = "adv-cursor-pointer";
      const tag = d.createElement("span");
      tag.className = "adv-cursor-name";
      el.append(dot, tag);
      this.presenceLayer.append(el);
      entry = { el, timer: null };
      this.cursors.set(userId, entry);
    }
    entry.el.style.setProperty("--adv-user-color", String(color || "#e6b85c"));
    entry.el.style.transform = `translate(${x}px, ${y}px)`;
    const tag = entry.el.querySelector(".adv-cursor-name");
    if (tag && tag.textContent !== name) tag.textContent = name;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.clearRemoteCursor(userId), 4000);
  }

  clearRemoteCursor(userId) {
    const entry = this.cursors.get(userId);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.el.remove();
    this.cursors.delete(userId);
  }

  showPing({ x = 0, y = 0, color = "#e6b85c", name = "", nodeId = null } = {}) {
    if (!this.presenceLayer) return;
    let px = x;
    let py = y;
    const cardEl = nodeId ? this.nodeEls.get(nodeId) : null;
    if (cardEl && this.data?.nodes?.[nodeId]) {
      const n = this.data.nodes[nodeId];
      const m = cardMetricsOf(n.kind);
      px = n.x + m.width / 2;
      py = n.y + m.height / 2;
      cardEl.classList.remove("adv-pinged");
      void cardEl.offsetWidth;
      cardEl.classList.add("adv-pinged");
      this.#trackTimer(() => cardEl.classList.remove("adv-pinged"), 1600);
    }

    const d = this.doc;
    const ring = d.createElement("div");
    ring.className = "adv-ping-ring";
    ring.style.left = `${px}px`;
    ring.style.top = `${py}px`;
    ring.style.setProperty("--adv-ping-color", String(color || "#e6b85c"));
    if (name) {
      const label = d.createElement("span");
      label.className = "adv-ping-name";
      label.textContent = name;
      ring.append(label);
    }
    this.presenceLayer.append(ring);
    this.#trackTimer(() => ring.remove(), 1800);
  }

  setRemoteHold(userId, { nodeId = null, name = "", color = "#e6b85c" } = {}) {
    if (!userId) return;
    const prev = this.holds.get(userId);
    if (prev) {
      clearTimeout(prev.timer);
      prev.badgeEl.remove();
      const prevEl = this.nodeEls.get(prev.nodeId);
      if (prevEl && ![...this.holds.values()].some(h => h !== prev && h.nodeId === prev.nodeId)) {
        prevEl.classList.remove("adv-remote-held");
      }
      this.holds.delete(userId);
    }
    if (!nodeId) return;
    const el = this.nodeEls.get(nodeId);
    if (!el) return;
    el.classList.add("adv-remote-held");
    el.style.setProperty("--adv-hold-color", String(color || "#e6b85c"));
    const badgeEl = this.doc.createElement("span");
    badgeEl.className = "adv-hold-badge";
    badgeEl.style.setProperty("--adv-hold-color", String(color || "#e6b85c"));
    badgeEl.textContent = name;
    el.append(badgeEl);
    const timer = setTimeout(() => this.setRemoteHold(userId, { nodeId: null }), 12_000);
    this.holds.set(userId, { nodeId, badgeEl, timer });
  }

  animateReveal(nodeIds = []) {
    for (const id of nodeIds) {
      const el = this.nodeEls.get(id);
      if (el) {
        this.#triggerRevealClass(el);
      } else {
        this._pendingReveals.add(id);
        this.#trackTimer(() => this._pendingReveals.delete(id), 2500);
      }
    }
  }

  #triggerRevealClass(el) {
    el.classList.remove("adv-just-revealed");
    void el.offsetWidth;
    el.classList.add("adv-just-revealed");
    this.#trackTimer(() => el.classList.remove("adv-just-revealed"), 1200);
  }

  destroy() {
    for (const entry of this.cursors.values()) clearTimeout(entry.timer);
    for (const entry of this.holds.values()) clearTimeout(entry.timer);
    for (const t of this._timers) clearTimeout(t);
    this.cursors.clear();
    this.holds.clear();
    this._pendingReveals.clear();
    this._timers.clear();
    this.stage.replaceChildren();
    this.nodeEls.clear();
    this.linkEls.clear();
    this.livePositions.clear();
  }
}
