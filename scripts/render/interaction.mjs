/**
 * Interações sobre um BoardRenderer:
 * - arrastar polaroids (com atualização dos fios em tempo real)
 * - puxar fios de alfinete a alfinete
 * - selecionar, editar e excluir cartões e fios
 * - arrastar documentos/imagens para cima do quadro (drop)
 * - atalhos de teclado (Delete/Backspace, Escape)
 *
 * Não grava no Foundry diretamente: dispara eventos no `renderer` para que o dono
 * (BoardApp na janela ou projeção na cena) decida como salvar.
 */
import { POLAROID } from "../constants.mjs";
import { roundCoord } from "../data/board-ops.mjs";
import { screenToWorld, stageScaleOf } from "./viewport.mjs";

const DRAG_THRESHOLD = 3;

export class BoardInteraction {
  /**
   * @param {import("./renderer.mjs").BoardRenderer} renderer
   * @param {object} [options]
   * @param {() => { color?: string, dash?: string }} [options.getActiveLinkStyle]
   */
  constructor(renderer, { getActiveLinkStyle = () => ({ color: "#b3121b", dash: "solid" }) } = {}) {
    this.renderer = renderer;
    this.getActiveLinkStyle = getActiveLinkStyle;
    this._abort = new AbortController();
    this.#bind();
  }

  get stage() { return this.renderer.stage; }
  get doc() { return this.renderer.doc; }

  #emit(name, detail) {
    this.renderer.dispatchEvent(new CustomEvent(name, { detail }));
  }

  #stageScale() {
    const s = this.stage;
    return stageScaleOf(s.getBoundingClientRect(), s.clientWidth, s.clientHeight);
  }

  #clientToWorld(clientX, clientY) {
    const s = this.stage;
    const rect = s.getBoundingClientRect();
    const scale = stageScaleOf(rect, s.clientWidth, s.clientHeight);
    return screenToWorld(this.renderer.view, (clientX - rect.left) / scale.x, (clientY - rect.top) / scale.y);
  }

  #bind() {
    const signal = this._abort.signal;
    const stage = this.stage;

    let cardDrag = null;
    let pinDrag = null;
    let hoverTargetEl = null;

    const clearHoverTarget = () => {
      if (hoverTargetEl) {
        hoverTargetEl.classList.remove("adv-drop-target");
        hoverTargetEl = null;
      }
    };

    /* ---------- Pointer Down ---------- */
    stage.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;

      // Alt + Clique em qualquer ponto do quadro dispara ping ("olhem aqui")
      if (event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        const card = event.target.closest?.(".adv-node");
        const world = this.#clientToWorld(event.clientX, event.clientY);
        this.#emit("boardping", { x: world.x, y: world.y, nodeId: card?.dataset.nodeId ?? null });
        return;
      }

      // Botões de ação rápida no canto do cartão
      const cardBtn = event.target.closest?.("[data-card-action]");
      if (cardBtn) {
        event.stopPropagation();
        const card = cardBtn.closest(".adv-node");
        const id = card?.dataset.nodeId;
        if (!id) return;
        const action = cardBtn.dataset.cardAction;
        if (action === "ping") {
          const pos = this.renderer.getNodePosition(id);
          const x = (pos?.x ?? 0) + POLAROID.width / 2;
          const y = (pos?.y ?? 0) + POLAROID.height / 2;
          this.#emit("boardping", { x, y, nodeId: id });
        } else if (action === "edit" && this.renderer.editable) this.#emit("nodeedit", { id });
        else if (action === "delete" && this.renderer.editable) this.#emit("nodedelete", { id });
        else if (action === "reveal" && this.renderer.canHide) this.#emit("nodereveal", { id });
        else if (action === "hide" && this.renderer.canHide) this.#emit("nodehide", { id });
        else if (action === "open" && card.dataset.uuid) this.#emit("nodeopen", { id, uuid: card.dataset.uuid });
        return;
      }

      // Puxar fio a partir do alfinete
      const pin = event.target.closest?.(".adv-pin");
      if (pin && this.renderer.editable) {
        const card = pin.closest(".adv-node");
        const fromId = card?.dataset.nodeId;
        if (!fromId) return;
        event.preventDefault();
        event.stopPropagation();
        this.renderer.select("node", fromId);
        pinDrag = { pointerId: event.pointerId, fromId, style: this.getActiveLinkStyle() };
        stage.setPointerCapture(event.pointerId);
        stage.classList.add("adv-linking");
        this.renderer.setPreviewLink(fromId, this.#clientToWorld(event.clientX, event.clientY), pinDrag.style);
        return;
      }

      // Arrastar cartão
      const card = event.target.closest?.(".adv-node");
      if (card) {
        const id = card.dataset.nodeId;
        this.renderer.select("node", id);
        if (!this.renderer.editable) return;
        const pos = this.renderer.getNodePosition(id);
        if (!pos) return;
        event.preventDefault();
        event.stopPropagation();
        cardDrag = {
          pointerId: event.pointerId,
          id,
          el: card,
          sx: event.clientX,
          sy: event.clientY,
          nx: pos.x,
          ny: pos.y,
          cx: pos.x,
          cy: pos.y,
          moved: false
        };
        stage.setPointerCapture(event.pointerId);
        return;
      }

      // Selecionar fio (pelo traço SVG ou pelo rótulo)
      const linkEl = event.target.closest?.(".adv-string-group, .adv-link-label");
      if (linkEl) {
        event.stopPropagation();
        this.renderer.select("link", linkEl.dataset.linkId);
        return;
      }

      // Clique no fundo vazio limpa seleção
      this.renderer.clearSelection();
    }, { signal });

    /* ---------- Pointer Move ---------- */
    stage.addEventListener("pointermove", event => {
      // Informa posição do cursor em coordenadas do quadro para presença ao vivo (socket)
      const cursorWorld = this.#clientToWorld(event.clientX, event.clientY);
      this.#emit("cursormove", { x: cursorWorld.x, y: cursorWorld.y });

      if (cardDrag && event.pointerId === cardDrag.pointerId) {
        const dx = event.clientX - cardDrag.sx;
        const dy = event.clientY - cardDrag.sy;
        if (!cardDrag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!cardDrag.moved) {
          cardDrag.moved = true;
          cardDrag.el.classList.add("adv-dragging");
          this.#emit("nodehold", { id: cardDrag.id });
        }
        const zoom = this.renderer.view.zoom;
        const scale = this.#stageScale();
        cardDrag.cx = roundCoord(cardDrag.nx + dx / (zoom * scale.x));
        cardDrag.cy = roundCoord(cardDrag.ny + dy / (zoom * scale.y));
        this.renderer.setNodePosition(cardDrag.id, cardDrag.cx, cardDrag.cy);
        return;
      }

      if (pinDrag && event.pointerId === pinDrag.pointerId) {
        this.renderer.setPreviewLink(pinDrag.fromId, cursorWorld, pinDrag.style);
        const under = this.#findCardAt(event.clientX, event.clientY, pinDrag.fromId);
        if (under !== hoverTargetEl) {
          clearHoverTarget();
          if (under) {
            hoverTargetEl = under;
            hoverTargetEl.classList.add("adv-drop-target");
          }
        }
      }
    }, { signal });

    stage.addEventListener("pointerleave", () => {
      this.#emit("cursorleave", {});
    }, { signal });

    /* ---------- Pointer Up / Cancel ---------- */
    const finishPointer = (event, cancelled = false) => {
      if (cardDrag && event.pointerId === cardDrag.pointerId) {
        const drag = cardDrag;
        cardDrag = null;
        drag.el.classList.remove("adv-dragging");
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (drag.moved) this.#emit("nodehold", { id: null });
        if (drag.moved && !cancelled) {
          this.#emit("nodemove", { id: drag.id, x: drag.cx, y: drag.cy });
        } else if (drag.moved && cancelled) {
          this.renderer.clearLivePosition(drag.id);
          if (this.renderer.data) this.renderer.sync(this.renderer.data);
        }
      }

      if (pinDrag && event.pointerId === pinDrag.pointerId) {
        const drag = pinDrag;
        pinDrag = null;
        stage.classList.remove("adv-linking");
        this.renderer.clearPreviewLink();
        clearHoverTarget();
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (!cancelled) {
          const target = this.#findCardAt(event.clientX, event.clientY, drag.fromId);
          const toId = target?.dataset.nodeId;
          if (toId && toId !== drag.fromId) {
            this.#emit("linkcreate", { from: drag.fromId, to: toId });
          }
        }
      }
    };
    stage.addEventListener("pointerup", e => finishPointer(e, false), { signal });
    stage.addEventListener("pointercancel", e => finishPointer(e, true), { signal });

    /* ---------- Clique duplo e botão direito ---------- */
    stage.addEventListener("dblclick", event => {
      if (event.target.closest?.("[data-card-action]")) return;
      const card = event.target.closest?.(".adv-node");
      if (card) {
        const id = card.dataset.nodeId;
        if (card.dataset.uuid) this.#emit("nodeopen", { id, uuid: card.dataset.uuid });
        else if (this.renderer.editable) this.#emit("nodeedit", { id });
        return;
      }
      const linkEl = event.target.closest?.(".adv-string-group, .adv-link-label");
      if (linkEl && this.renderer.editable) {
        this.#emit("linkedit", { id: linkEl.dataset.linkId });
      }
    }, { signal });

    stage.addEventListener("contextmenu", event => {
      if (!this.renderer.editable) return;
      const card = event.target.closest?.(".adv-node");
      if (card) {
        event.preventDefault();
        this.renderer.select("node", card.dataset.nodeId);
        this.#emit("nodeedit", { id: card.dataset.nodeId });
        return;
      }
      const linkEl = event.target.closest?.(".adv-string-group, .adv-link-label");
      if (linkEl) {
        event.preventDefault();
        this.renderer.select("link", linkEl.dataset.linkId);
        this.#emit("linkedit", { id: linkEl.dataset.linkId });
      }
    }, { signal });

    /* ---------- Drag & Drop (barra lateral do Foundry / imagens) ---------- */
    stage.addEventListener("dragover", event => {
      if (!this.renderer.allowDrop) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      stage.classList.add("adv-drop-active");
    }, { signal });

    stage.addEventListener("dragleave", event => {
      if (event.relatedTarget && stage.contains(event.relatedTarget)) return;
      stage.classList.remove("adv-drop-active");
    }, { signal });

    stage.addEventListener("drop", event => {
      stage.classList.remove("adv-drop-active");
      if (!this.renderer.allowDrop) return;
      event.preventDefault();
      this.#emit("dropdocument", { event, world: this.#clientToWorld(event.clientX, event.clientY) });
    }, { signal });

    /* ---------- Teclado (Delete / Escape) ---------- */
    stage.addEventListener("keydown", event => {
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) return;
      if (event.key === "Escape") {
        this.renderer.clearSelection();
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && this.renderer.editable) {
        const { kind, id } = this.renderer.selection;
        if (!id) return;
        event.preventDefault();
        if (kind === "node") this.#emit("nodedelete", { id });
        else if (kind === "link") this.#emit("linkdelete", { id });
      }
    }, { signal });
  }

  #findCardAt(clientX, clientY, excludeId) {
    const els = this.doc.elementsFromPoint?.(clientX, clientY) ?? [];
    for (const el of els) {
      const card = el.closest?.(".adv-node");
      if (card && card.dataset.nodeId !== excludeId) return card;
    }
    return null;
  }

  destroy() {
    this._abort.abort();
  }
}
