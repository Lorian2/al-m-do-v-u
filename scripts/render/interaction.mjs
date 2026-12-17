/**
 * Interações sobre um BoardRenderer:
 * - arrastar um ou vários cartões selecionados (com atualização dos fios em tempo real)
 * - seleção múltipla com Shift+Clique ou Shift+Arrastar no fundo (caixa marquee)
 * - ligar fios de 3 formas: arrastar o alfinete, clicar no alfinete / botão "Ligar fio" e depois
 *   clicar no destino, ou ativar o Modo Fio na barra
 * - ping com Alt+Clique ou botão do cartão
 * - editar e excluir cartões/fios (botões, clique duplo, botão direito, Delete)
 * - soltar documentos da barra lateral (drop)
 */
import { cardMetricsOf, MIN_ZONE_SIZE } from "../constants.mjs";
import { nodesInRect, roundCoord } from "../data/board-ops.mjs";
import { screenToWorld, stageScaleOf } from "./viewport.mjs";

const DRAG_THRESHOLD = 3;

export class BoardInteraction {
  constructor(renderer, { getActiveLinkStyle = () => ({ color: "#b3121b", dash: "solid" }) } = {}) {
    this.renderer = renderer;
    this.getActiveLinkStyle = getActiveLinkStyle;
    this.linkMode = false;
    this._pendingLink = null;
    this._hoverTargetEl = null;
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

  #clearHoverTarget() {
    if (this._hoverTargetEl) {
      this._hoverTargetEl.classList.remove("adv-drop-target");
      this._hoverTargetEl = null;
    }
  }

  #setHoverTarget(el) {
    if (el === this._hoverTargetEl) return;
    this.#clearHoverTarget();
    if (el) {
      this._hoverTargetEl = el;
      this._hoverTargetEl.classList.add("adv-drop-target");
    }
  }

  /** Inicia o modo clique-para-ligar a partir de um cartão (o fio elástico acompanha o mouse). */
  startLinkFrom(fromId, cursorWorld = null) {
    if (!this.renderer.editable || !fromId) return;
    const style = this.getActiveLinkStyle();
    this._pendingLink = { fromId, style };
    this.stage.classList.add("adv-linking");
    this.renderer.setLinkSource(fromId);
    this.renderer.selectNode(fromId);
    if (cursorWorld) this.renderer.setPreviewLink(fromId, cursorWorld, style);
  }

  /** Cancela qualquer ligação pendente em andamento. */
  cancelPendingLink() {
    if (!this._pendingLink) return;
    this._pendingLink = null;
    this.stage.classList.remove("adv-linking");
    this.renderer.setLinkSource(null);
    this.renderer.clearPreviewLink();
    this.#clearHoverTarget();
  }

  /** Liga ou desliga o Modo Fio contínuo (clicar em cartão A → clicar em cartão B). */
  setLinkMode(active) {
    const next = Boolean(active) && this.renderer.editable;
    if (next === this.linkMode) return;
    this.linkMode = next;
    this.renderer.setLinkMode(next);
    if (!next) this.cancelPendingLink();
    this.#emit("linkmodechange", { active: next });
  }

  #bind() {
    const signal = this._abort.signal;
    const stage = this.stage;

    let groupDrag = null;
    let pinDrag = null;
    let marqueeDrag = null;
    let zoneDrag = null;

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

      // Se já estamos escolhendo o destino de um fio (clique-para-ligar)
      if (this._pendingLink) {
        const pending = this._pendingLink;
        const card = event.target.closest?.(".adv-node");
        const toId = card?.dataset.nodeId;
        event.preventDefault();
        event.stopPropagation();
        this.cancelPendingLink();
        if (toId && toId !== pending.fromId) {
          this.#emit("linkcreate", { from: pending.fromId, to: toId });
        }
        return;
      }

      // Botões de ação rápida acima do cartão
      const cardBtn = event.target.closest?.("[data-card-action]");
      if (cardBtn) {
        event.stopPropagation();
        const card = cardBtn.closest(".adv-node");
        const id = card?.dataset.nodeId;
        if (!id) return;
        const action = cardBtn.dataset.cardAction;
        if (action === "link" && this.renderer.editable) {
          event.preventDefault();
          this.startLinkFrom(id, this.#clientToWorld(event.clientX, event.clientY));
        } else if (action === "ping") {
          const pos = this.renderer.getNodePosition(id);
          const m = cardMetricsOf(card.dataset.kind);
          this.#emit("boardping", { x: (pos?.x ?? 0) + m.width / 2, y: (pos?.y ?? 0) + m.height / 2, nodeId: id });
        } else if (action === "lock" && this.renderer.editable) this.#emit("nodelocktoggle", { id });
        else if (action === "edit" && this.renderer.editable) this.#emit("nodeedit", { id });
        else if (action === "delete" && this.renderer.editable) this.#emit("nodesdelete", { ids: [id] });
        else if (action === "reveal" && this.renderer.canHide) this.#emit("nodereveal", { id });
        else if (action === "hide" && this.renderer.canHide) this.#emit("nodehide", { id });
        else if (action === "open" && card.dataset.uuid) this.#emit("nodeopen", { id, uuid: card.dataset.uuid });
        return;
      }

      // Botões e arrasto/redimensionamento de Zonas de agrupamento no fundo
      const zoneBtn = event.target.closest?.("[data-zone-action]");
      if (zoneBtn && this.renderer.editable) {
        event.stopPropagation();
        const zoneEl = zoneBtn.closest(".adv-zone");
        const zid = zoneEl?.dataset.zoneId;
        if (!zid) return;
        const action = zoneBtn.dataset.zoneAction;
        if (action === "edit") this.#emit("zoneedit", { id: zid });
        else if (action === "lock") this.#emit("zonelocktoggle", { id: zid });
        else if (action === "delete") this.#emit("zonedelete", { id: zid });
        return;
      }

      const zoneHeader = event.target.closest?.(".adv-zone-header");
      const zoneResize = event.target.closest?.(".adv-zone-resize");
      if ((zoneHeader || zoneResize) && this.renderer.editable) {
        const zoneEl = (zoneHeader || zoneResize).closest(".adv-zone");
        const zid = zoneEl?.dataset.zoneId;
        const zone = zid ? this.renderer.data?.zones?.[zid] : null;
        if (!zone || zone.locked) return;
        event.preventDefault();
        event.stopPropagation();
        zoneDrag = {
          mode: zoneResize ? "resize" : "move",
          pointerId: event.pointerId,
          id: zid,
          el: zoneEl,
          sx: event.clientX,
          sy: event.clientY,
          ox: zone.x, oy: zone.y, ow: zone.width, oh: zone.height,
          nx: zone.x, ny: zone.y, nw: zone.width, nh: zone.height,
          moved: false
        };
        stage.setPointerCapture(event.pointerId);
        return;
      }

      // Modo Fio contínuo: clicar num cartão escolhe a origem do fio
      if (this.linkMode && this.renderer.editable) {
        const card = event.target.closest?.(".adv-node");
        if (card) {
          event.preventDefault();
          event.stopPropagation();
          this.startLinkFrom(card.dataset.nodeId, this.#clientToWorld(event.clientX, event.clientY));
          return;
        }
      }

      // Puxar fio a partir do alfinete (arrastar OU apenas clicar e escolher o destino)
      const pin = event.target.closest?.(".adv-pin");
      if (pin && this.renderer.editable) {
        const card = pin.closest(".adv-node");
        const fromId = card?.dataset.nodeId;
        if (!fromId) return;
        event.preventDefault();
        event.stopPropagation();
        this.renderer.selectNode(fromId);
        this.renderer.setLinkSource(fromId);
        pinDrag = {
          pointerId: event.pointerId,
          fromId,
          sx: event.clientX,
          sy: event.clientY,
          moved: false,
          style: this.getActiveLinkStyle()
        };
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

        // Prepara arrasto em grupo apenas para cartões selecionados que NÃO estejam travados
        const origins = new Map();
        for (const sid of this.renderer.selectedNodeIds) {
          if (this.renderer.data?.nodes?.[sid]?.locked) continue;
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

      if (this._pendingLink) {
        this.renderer.setPreviewLink(this._pendingLink.fromId, cursorWorld, this.getActiveLinkStyle());
        this.#setHoverTarget(this.#findCardAt(event.clientX, event.clientY, this._pendingLink.fromId));
        return;
      }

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

      if (zoneDrag && event.pointerId === zoneDrag.pointerId) {
        const dx = event.clientX - zoneDrag.sx;
        const dy = event.clientY - zoneDrag.sy;
        if (!zoneDrag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        zoneDrag.moved = true;
        const zoom = this.renderer.view.zoom;
        const scale = this.#stageScale();
        const wdx = dx / (zoom * scale.x);
        const wdy = dy / (zoom * scale.y);
        if (zoneDrag.mode === "move") {
          zoneDrag.nx = roundCoord(zoneDrag.ox + wdx);
          zoneDrag.ny = roundCoord(zoneDrag.oy + wdy);
          zoneDrag.el.style.left = `${zoneDrag.nx}px`;
          zoneDrag.el.style.top = `${zoneDrag.ny}px`;
        } else {
          zoneDrag.nw = Math.max(MIN_ZONE_SIZE.width, roundCoord(zoneDrag.ow + wdx));
          zoneDrag.nh = Math.max(MIN_ZONE_SIZE.height, roundCoord(zoneDrag.oh + wdy));
          zoneDrag.el.style.width = `${zoneDrag.nw}px`;
          zoneDrag.el.style.height = `${zoneDrag.nh}px`;
        }
        return;
      }

      if (marqueeDrag && event.pointerId === marqueeDrag.pointerId) {
        marqueeDrag.x2 = cursorWorld.x;
        marqueeDrag.y2 = cursorWorld.y;
        this.renderer.setMarquee(marqueeDrag);
        return;
      }

      if (pinDrag && event.pointerId === pinDrag.pointerId) {
        if (!pinDrag.moved && Math.hypot(event.clientX - pinDrag.sx, event.clientY - pinDrag.sy) >= 6) {
          pinDrag.moved = true;
        }
        this.renderer.setPreviewLink(pinDrag.fromId, cursorWorld, pinDrag.style);
        this.#setHoverTarget(this.#findCardAt(event.clientX, event.clientY, pinDrag.fromId));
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
          this.#emit("nodesmove", {
            positions: drag.current,
            prevPositions: Object.fromEntries(drag.origins)
          });
        } else if (drag.moved && cancelled) {
          this.renderer.clearLivePositions();
          if (this.renderer.data) this.renderer.sync(this.renderer.data);
        }
      }

      if (zoneDrag && event.pointerId === zoneDrag.pointerId) {
        const d = zoneDrag;
        zoneDrag = null;
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (d.moved && !cancelled) {
          const patch = d.mode === "move" ? { x: d.nx, y: d.ny } : { width: d.nw, height: d.nh };
          const prev = d.mode === "move" ? { x: d.ox, y: d.oy } : { width: d.ow, height: d.oh };
          this.#emit("zoneupdate", { id: d.id, patch, prev });
        } else if (d.moved && cancelled && this.renderer.data) {
          this.renderer.sync(this.renderer.data);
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
        if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        if (!cancelled) {
          const target = this.#findCardAt(event.clientX, event.clientY, drag.fromId);
          const toId = target?.dataset.nodeId;
          if (toId && toId !== drag.fromId) {
            stage.classList.remove("adv-linking");
            this.renderer.setLinkSource(null);
            this.renderer.clearPreviewLink();
            this.#clearHoverTarget();
            this.#emit("linkcreate", { from: drag.fromId, to: toId });
            return;
          }
          // Clique simples no alfinete (sem arrastar): mantém fio elástico aberto até clicar no destino!
          if (!drag.moved) {
            this.startLinkFrom(drag.fromId, this.#clientToWorld(event.clientX, event.clientY));
            return;
          }
        }
        stage.classList.remove("adv-linking");
        this.renderer.setLinkSource(null);
        this.renderer.clearPreviewLink();
        this.#clearHoverTarget();
      }
    };
    stage.addEventListener("pointerup", e => finishPointer(e, false), { signal });
    stage.addEventListener("pointercancel", e => finishPointer(e, true), { signal });

    /* ---------- Clique duplo e botão direito ---------- */
    stage.addEventListener("dblclick", event => {
      if (this._pendingLink || this.linkMode) return;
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
        return;
      }
      const zoneHeader = event.target.closest?.(".adv-zone-header");
      if (zoneHeader && this.renderer.editable && !event.target.closest?.("[data-zone-action]")) {
        const zid = zoneHeader.closest(".adv-zone")?.dataset.zoneId;
        if (zid) this.#emit("zoneedit", { id: zid });
      }
    }, { signal });

    stage.addEventListener("contextmenu", event => {
      if (this._pendingLink || this.linkMode) {
        event.preventDefault();
        this.cancelPendingLink();
        if (this.linkMode) this.setLinkMode(false);
        return;
      }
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
        if (this._pendingLink) { this.cancelPendingLink(); return; }
        if (this.linkMode) { this.setLinkMode(false); return; }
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
    this.cancelPendingLink();
    this._abort.abort();
  }
}
