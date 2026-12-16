/**
 * Interações sobre um BoardRenderer:
 * - arrastar um ou vários cartões selecionados (com atualização dos fios em tempo real)
 * - seleção múltipla com Shift+Clique ou Shift+Arrastar no fundo (caixa marquee)
 * - puxar fios de alfinete a alfinete
 * - ping com Alt+Clique ou botão do cartão
 * - editar e excluir cartões/fios (botões, clique duplo, botão direito, Delete)
 * - soltar documentos da barra lateral (drop)
 */
import { cardMetricsOf } from "../constants.mjs";
import { nodesInRect, roundCoord } from "../data/board-ops.mjs";
import { screenToWorld, stageScaleOf } from "./viewport.mjs";

const DRAG_THRESHOLD = 3;

export class BoardInteraction {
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

    let groupDrag = null;
    let pinDrag = null;
    let marqueeDrag = null;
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
          const m = cardMetricsOf(card.dataset.kind);
          this.#emit("boardping", { x: (pos?.x ?? 0) + m.width / 2, y: (pos?.y ?? 0) + m.height / 2, nodeId: id });
        } else if (action === "edit" && this.renderer.editable) this.#emit("nodeedit", { id });
        else if (action === "delete" && this.renderer.editable) this.#emit("nodesdelete", { ids: [id] });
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
        this.renderer.selectNode(fromId);
        pinDrag = { pointerId: event.pointerId, fromId, style: this.getActiveLinkStyle() };
        stage.setPointerCapture(event.pointerId);
        stage.classList.add("adv-linking");
        this.renderer.setPreviewLink(fromId, this.#clientToWorld(event.clientX, event.clientY), pinDrag.style);
        return;
      }

      // Selecionar / arrastar um ou vários cartões
      const card = event.target.closest?.(".adv-node");
      if (card) {
        const id = card.dataset.nodeId;
        if (event.shiftKey) {
          this.renderer.selectNode(id, { toggle: true });
          return;
        }
        if (!this.renderer.selectedNodeIds.has(id)) {
          this.renderer.selectNode(id);
        }
        if (!this.renderer.editable) return;

        // Prepara arrasto em grupo para todos os cartões selecionados
        const origins = new Map();
        for (const sid of this.renderer.selectedNodeIds) {
          const pos = this.renderer.getNodePosition(sid);
          if (pos) origins.set(sid, { x: pos.x, y: pos.y });
        }
        if (!origins.size) return;
        event.preventDefault();
        event.stopPropagation();
        groupDrag = {
          pointerId: event.pointerId,
          primaryId: id,
          sx: event.clientX,
          sy: event.clientY,
          origins,
          current: {},
          moved: false
        };
        stage.setPointerCapture(event.pointerId);
        return;
      }

      // Selecionar fio (pelo traço SVG ou pelo rótulo)
      const linkEl = event.target.closest?.(".adv-string-group, .adv-link-label");
      if (linkEl) {
        event.stopPropagation();
        this.renderer.selectLink(linkEl.dataset.linkId);
        return;
      }

      // Shift + Arrastar no fundo vazio desenha caixa de seleção múltipla (marquee)
      if (event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        const start = this.#clientToWorld(event.clientX, event.clientY);
        marqueeDrag = { pointerId: event.pointerId, x1: start.x, y1: start.y, x2: start.x, y2: start.y };
        stage.setPointerCapture(event.pointerId);
        this.renderer.setMarquee(marqueeDrag);
        return;
      }

      // Clique no fundo vazio limpa seleção
      this.renderer.clearSelection();
    }, { signal });

    /* ---------- Pointer Move ---------- */
    stage.addEventListener("pointermove", event => {
      const cursorWorld = this.#clientToWorld(event.clientX, event.clientY);
      this.#emit("cursormove", { x: cursorWorld.x, y: cursorWorld.y });

      if (groupDrag && event.pointerId === groupDrag.pointerId) {
        const dx = event.clientX - groupDrag.sx;
        const dy = event.clientY - groupDrag.sy;
        if (!groupDrag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!groupDrag.moved) {
          groupDrag.moved = true;
          for (const sid of groupDrag.origins.keys()) {
            this.renderer.nodeEls.get(sid)?.classList.add("adv-dragging");
          }
          this.#emit("nodehold", { id: groupDrag.primaryId });
        }
        const zoom = this.renderer.view.zoom;
        const scale = this.#stageScale();
        const wdx = dx / (zoom * scale.x);
        const wdy = dy / (zoom * scale.y);
        const nextPositions = {};
        for (const [sid, orig] of groupDrag.origins) {
          nextPositions[sid] = { x: roundCoord(orig.x + wdx), y: roundCoord(orig.y + wdy) };
        }
        groupDrag.current = nextPositions;
        this.renderer.setNodesPositions(nextPositions);
        return;
      }

      if (marqueeDrag && event.pointerId === marqueeDrag.pointerId) {
        marqueeDrag.x2 = cursorWorld.x;
        marqueeDrag.y2 = cursorWorld.y;
        this.renderer.setMarquee(marqueeDrag);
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
      if (groupDrag && event.pointerId === groupDrag.pointerId) {
        const drag = groupDrag;
        groupDrag = null;
        for (const sid of drag.origins.keys()) {
          this.renderer.nodeEls.get(sid)?.classList.remove("adv-dragging");
        }
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (drag.moved) this.#emit("nodehold", { id: null });
        if (drag.moved && !cancelled) {
          this.#emit("nodesmove", { positions: drag.current });
        } else if (drag.moved && cancelled) {
          this.renderer.clearLivePositions();
          if (this.renderer.data) this.renderer.sync(this.renderer.data);
        }
      }

      if (marqueeDrag && event.pointerId === marqueeDrag.pointerId) {
        const rect = marqueeDrag;
        marqueeDrag = null;
        this.renderer.clearMarquee();
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (!cancelled && this.renderer.data) {
          const hits = nodesInRect(this.renderer.data.nodes, rect);
          this.renderer.selectNodes(hits);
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
        this.renderer.selectNode(card.dataset.nodeId);
        this.#emit("nodeedit", { id: card.dataset.nodeId });
        return;
      }
      const linkEl = event.target.closest?.(".adv-string-group, .adv-link-label");
      if (linkEl) {
        event.preventDefault();
        this.renderer.selectLink(linkEl.dataset.linkId);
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
        const sel = this.renderer.selection;
        if (!sel.ids.length) return;
        event.preventDefault();
        if (sel.kind === "node") this.#emit("nodesdelete", { ids: sel.ids });
        else if (sel.kind === "link") this.#emit("linkdelete", { id: sel.id });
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
