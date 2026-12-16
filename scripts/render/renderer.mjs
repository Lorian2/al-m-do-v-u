/**
 * Desenha um quadro (cartões em DOM + fios em SVG + rótulos de fios) dentro de um contêiner qualquer.
 * A janela usa pan/zoom próprios; a projeção na cena (fase 3) vai comandar a vista de fora.
 *
 * Estrutura gerada:
 *   .adv-stage                (o contêiner recebido: recorta e recebe o mouse)
 *     .adv-world              (transform: translate + scale)
 *       .adv-nodes            cartões (polaroids)
 *       svg.adv-strings       fios de alfinete a alfinete + prévia ao puxar fio
 *       .adv-link-labels      rótulos dos fios no ponto médio da curva
 */
import { POLAROID } from "../constants.mjs";
import { dashArray, pinPoint, stringMidpoint, stringPath } from "./strings.mjs";
import { clampZoom, fitView, nodesBounds, wheelFactor, zoomAt } from "./viewport.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLACEHOLDER = "icons/svg/mystery-man.svg";

export class BoardRenderer extends EventTarget {
  /**
   * @param {HTMLElement} stage
   * @param {object} [options]
   * @param {boolean} [options.panZoom=true]   liga pan e zoom com o mouse
   * @param {boolean} [options.editable=false] mostra controles de edição nos cartões e permite editar
   * @param {boolean} [options.canHide=false]  mostra controle de ocultar/revelar (só Mestre)
   * @param {boolean} [options.allowDrop=false] aceita soltar documentos (edição ou sugestão)
   * @param {{ edit?: string, open?: string, remove?: string, reveal?: string, hide?: string, hiddenBadge?: string, pinHint?: string }} [options.labels]
   */
  constructor(stage, { panZoom = true, editable = false, canHide = false, allowDrop = false, labels = {} } = {}) {
    super();
    this.stage = stage;
    this.editable = editable;
    this.canHide = canHide;
    this.allowDrop = allowDrop || editable;
    this.labels = {
      edit: labels.edit ?? "Editar",
      open: labels.open ?? "Abrir documento",
      remove: labels.remove ?? "Excluir",
      reveal: labels.reveal ?? "Revelar",
      hide: labels.hide ?? "Ocultar",
      ping: labels.ping ?? "Apontar (ping)",
      hiddenBadge: labels.hiddenBadge ?? "Oculto",
      pinHint: labels.pinHint ?? "Arraste até outro cartão para ligar um fio"
    };
    this.view = { x: 0, y: 0, zoom: 1 };
    this.data = null;
    /** @type {{ kind: "node"|"link"|null, id: string|null }} */
    this.selection = { kind: null, id: null };
    /** Posições temporárias durante arrasto (sem mutar this.data). */
    this.livePositions = new Map();
    /** @type {Map<string, HTMLElement>} */
    this.nodeEls = new Map();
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
    this.world.append(this.nodesLayer, this.svg, this.labelsLayer, this.presenceLayer);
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

  /** Zoom pelo centro da área visível. */
  zoomBy(factor) {
    const { width, height } = this.stage.getBoundingClientRect();
    this.setView(zoomAt(this.view, width / 2, height / 2, factor));
  }

  /** Centro atual da tela em coordenadas do quadro. */
  viewportCenter() {
    const { width, height } = this.stage.getBoundingClientRect();
    return {
      x: (width / 2 - this.view.x) / this.view.zoom,
      y: (height / 2 - this.view.y) / this.view.zoom
    };
  }

  /** Enquadra todos os cartões (ou centraliza a origem se o quadro estiver vazio). */
  fit() {
    const { width, height } = this.stage.getBoundingClientRect();
    const nodes = this.data ? Object.values(this.data.nodes) : [];
    this.setView(fitView(nodesBounds(nodes, POLAROID), width, height));
  }

  #bindPanZoom() {
    const stage = this.stage;
    let drag = null;

    stage.addEventListener("pointerdown", event => {
      const onInteractive = event.target.closest?.(".adv-node, .adv-string-group, .adv-link-label");
      const pan = (event.button === 1) || (event.button === 0 && !onInteractive);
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
  /*  Seleção e prévia ao vivo                 */
  /* ---------------------------------------- */

  select(kind, id) {
    if (this.selection.kind === kind && this.selection.id === id) return;
    this.#clearSelectionClasses();
    this.selection = { kind, id };
    if (kind === "node" && id) {
      this.nodeEls.get(id)?.classList.add("adv-selected");
    } else if (kind === "link" && id) {
      const entry = this.linkEls.get(id);
      entry?.group.classList.add("adv-selected");
      entry?.labelEl?.classList.add("adv-selected");
    }
    this.dispatchEvent(new CustomEvent("selectionchange", { detail: { ...this.selection } }));
  }

  clearSelection() {
    this.select(null, null);
  }

  #clearSelectionClasses() {
    for (const el of this.nodeEls.values()) el.classList.remove("adv-selected");
    for (const entry of this.linkEls.values()) {
      entry.group.classList.remove("adv-selected");
      entry.labelEl?.classList.remove("adv-selected");
    }
  }

  /** Move um cartão só na tela (60fps durante arrasto) e atualiza os fios ligados a ele. */
  setNodePosition(id, x, y) {
    const el = this.nodeEls.get(id);
    if (!el) return;
    this.livePositions.set(id, { x, y });
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.#refreshConnectedLinks(id);
  }

  /** Limpa a posição temporária de arrasto de um cartão. */
  clearLivePosition(id) {
    this.livePositions.delete(id);
  }

  /** Posição efetiva (temporária durante arrasto ou salva no documento). */
  getNodePosition(id) {
    const live = this.livePositions.get(id);
    if (live) return live;
    const node = this.data?.nodes?.[id];
    return node ? { x: node.x, y: node.y } : null;
  }

  /** Mostra o fio elástico enquanto o usuário arrasta a partir de um alfinete. */
  setPreviewLink(fromId, targetPoint, style = {}) {
    const pos = this.getNodePosition(fromId);
    if (!pos) return;
    const a = pinPoint(pos);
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

  /* ---------------------------------------- */
  /*  Conteúdo                                 */
  /* ---------------------------------------- */

  /**
   * Sincroniza o DOM com os dados do quadro: cria, atualiza e remove só o que mudou.
   * @param {object} data  o `system` da página (BoardData)
   */
  sync(data) {
    this.data = data;
    this.livePositions.clear();
    this.stage.dataset.theme = data.theme;

    const seen = new Set();
    for (const [id, node] of Object.entries(data.nodes)) {
      seen.add(id);
      let el = this.nodeEls.get(id);
      if (!el) {
        el = this.#createNode(id);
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
        if (this.selection.kind === "node" && this.selection.id === id) this.clearSelection();
      }
    }
    this.#syncLinks(data);
  }

  #createNode(id) {
    const d = this.doc;
    const el = d.createElement("figure");
    el.className = "adv-node adv-polaroid";
    el.dataset.nodeId = id;

    const pin = d.createElement("span");
    pin.className = "adv-pin";
    pin.title = this.labels.pinHint;

    const actions = d.createElement("div");
    actions.className = "adv-card-actions";
    actions.append(
      this.#makeCardBtn("ping", "fa-solid fa-bullseye", this.labels.ping),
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
    el.append(pin, hiddenTag, actions, photo, caption);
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
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.setProperty("--adv-rot", `${node.rotation}deg`);
    el.style.setProperty("--adv-pin", String(node.pin || "#b3121b"));
    el.classList.toggle("adv-linked-doc", !!node.uuid);
    el.classList.toggle("adv-hidden", !!node.hidden);
    const img = el.querySelector("img");
    const src = node.img || PLACEHOLDER;
    if (img.getAttribute("src") !== src) {
      el.classList.remove("adv-missing");
      img.src = src;
    }
    img.alt = node.caption;
    const caption = el.querySelector("figcaption");
    if (caption.textContent !== node.caption) caption.textContent = node.caption;
    if (node.uuid) el.dataset.uuid = node.uuid;
    else delete el.dataset.uuid;
  }

  #syncLinks(data) {
    const seen = new Set();
    for (const [id, link] of Object.entries(data.links)) {
      const a = this.getNodePosition(link.from);
      const b = this.getNodePosition(link.to);
      if (!a || !b || link.from === link.to) continue;
      seen.add(id);
      let entry = this.linkEls.get(id);
      if (!entry) {
        entry = this.#createLink(id);
        this.linkEls.set(id, entry);
        // Insere antes do fio de prévia para a prévia ficar sempre por cima.
        this.svg.insertBefore(entry.group, this.previewPath);
      }
      this.#updateLink(id, entry, link, data);
    }
    for (const [id, entry] of this.linkEls) {
      if (!seen.has(id)) {
        entry.group.remove();
        entry.labelEl?.remove();
        this.linkEls.delete(id);
        if (this.selection.kind === "link" && this.selection.id === id) this.clearSelection();
      }
    }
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
    const posA = this.getNodePosition(link.from);
    const posB = this.getNodePosition(link.to);
    if (!posA || !posB) return;
    const a = pinPoint(posA);
    const b = pinPoint(posB);
    const dAttr = stringPath(a, b);
    const style = data.legend[link.type] ?? Object.values(data.legend)[0] ?? { color: "#b3121b", dash: "solid" };

    entry.group.classList.toggle("adv-hidden", !!link.hidden);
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
      entry.labelEl.classList.toggle("adv-selected", this.selection.kind === "link" && this.selection.id === id);
    } else if (entry.labelEl) {
      entry.labelEl.remove();
      entry.labelEl = null;
    }
  }

  #refreshConnectedLinks(nodeId) {
    if (!this.data) return;
    for (const [id, link] of Object.entries(this.data.links)) {
      if (link.from !== nodeId && link.to !== nodeId) continue;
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

  /** Mostra ou move o cursor de outro jogador em coordenadas do quadro. */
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

  /** Exibe um anel pulsante de ping no quadro (e destaca o cartão se `nodeId` for informado). */
  showPing({ x = 0, y = 0, color = "#e6b85c", name = "", nodeId = null } = {}) {
    if (!this.presenceLayer) return;
    let px = x;
    let py = y;
    const cardEl = nodeId ? this.nodeEls.get(nodeId) : null;
    if (cardEl && this.data?.nodes?.[nodeId]) {
      const n = this.data.nodes[nodeId];
      px = n.x + POLAROID.width / 2;
      py = n.y + POLAROID.height / 2;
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

  /** Destaca um cartão enquanto outro usuário o está arrastando. */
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

  /** Dispara a animação de revelação (pregar + brilho) em um ou mais cartões. */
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
