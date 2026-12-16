/**
 * Desenha um quadro (cartões em DOM + fios em SVG) dentro de um contêiner qualquer.
 * A janela usa pan/zoom próprios; a projeção na cena (fase 3) vai comandar a vista de fora.
 *
 * Estrutura gerada:
 *   .adv-stage            (o contêiner recebido: recorta e recebe o mouse)
 *     .adv-world          (transform: translate + scale)
 *       .adv-nodes        cartões
 *       svg.adv-strings   fios por cima das fotos, de alfinete a alfinete
 */
import { POLAROID } from "../constants.mjs";
import { dashArray, pinPoint, stringPath } from "./strings.mjs";
import { clampZoom, fitView, nodesBounds, wheelFactor, zoomAt } from "./viewport.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLACEHOLDER = "icons/svg/mystery-man.svg";

export class BoardRenderer extends EventTarget {
  /**
   * @param {HTMLElement} stage
   * @param {object} [options]
   * @param {boolean} [options.panZoom=true]  liga pan e zoom com o mouse
   */
  constructor(stage, { panZoom = true } = {}) {
    super();
    this.stage = stage;
    this.view = { x: 0, y: 0, zoom: 1 };
    this.data = null;
    /** @type {Map<string, HTMLElement>} */
    this.nodeEls = new Map();
    /** @type {Map<string, SVGPathElement>} */
    this.linkEls = new Map();
    this.#build();
    if (panZoom) this.#bindPanZoom();
  }

  get doc() {
    return this.stage.ownerDocument;
  }

  #build() {
    const d = this.doc;
    this.stage.classList.add("adv-stage");
    this.world = d.createElement("div");
    this.world.className = "adv-world";
    this.nodesLayer = d.createElement("div");
    this.nodesLayer.className = "adv-nodes";
    this.svg = d.createElementNS(SVG_NS, "svg");
    this.svg.classList.add("adv-strings");
    this.svg.setAttribute("aria-hidden", "true");
    this.world.append(this.nodesLayer, this.svg);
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
    // O fundo de cortiça acompanha o pan e o zoom (variáveis lidas pelo CSS).
    this.stage.style.setProperty("--adv-zoom", String(zoom));
    this.stage.style.setProperty("--adv-px", `${x}px`);
    this.stage.style.setProperty("--adv-py", `${y}px`);
  }

  /** Zoom pelo centro da área visível. */
  zoomBy(factor) {
    const { width, height } = this.stage.getBoundingClientRect();
    this.setView(zoomAt(this.view, width / 2, height / 2, factor));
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
      const onCard = event.target.closest?.(".adv-node");
      const pan = (event.button === 1) || (event.button === 0 && !onCard);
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

    // Evita o "autoscroll" do botão do meio no Windows.
    stage.addEventListener("mousedown", event => { if (event.button === 1) event.preventDefault(); });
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
    }
    for (const [id, el] of this.nodeEls) {
      if (!seen.has(id)) { el.remove(); this.nodeEls.delete(id); }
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
    el.append(pin, photo, caption);
    return el;
  }

  #updateNode(el, node) {
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.setProperty("--adv-rot", `${node.rotation}deg`);
    el.style.setProperty("--adv-pin", node.pin);
    el.classList.toggle("adv-linked-doc", !!node.uuid);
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
      const a = data.nodes[link.from];
      const b = data.nodes[link.to];
      if (!a || !b || link.from === link.to) continue;
      seen.add(id);
      let path = this.linkEls.get(id);
      if (!path) {
        path = this.doc.createElementNS(SVG_NS, "path");
        path.classList.add("adv-string");
        path.dataset.linkId = id;
        this.linkEls.set(id, path);
        this.svg.append(path);
      }
      const style = data.legend[link.type] ?? data.legend.confirmed ?? { color: "#b3121b", dash: "solid" };
      path.setAttribute("d", stringPath(pinPoint(a), pinPoint(b)));
      path.style.setProperty("--adv-string", style.color);
      const dash = dashArray(style.dash);
      if (dash) path.setAttribute("stroke-dasharray", dash);
      else path.removeAttribute("stroke-dasharray");
      path.dataset.type = link.type;
    }
    for (const [id, path] of this.linkEls) {
      if (!seen.has(id)) { path.remove(); this.linkEls.delete(id); }
    }
  }

  destroy() {
    this.stage.replaceChildren();
    this.nodeEls.clear();
    this.linkEls.clear();
  }
}
