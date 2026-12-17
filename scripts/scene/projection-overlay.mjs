/**
 * Sobreposição DOM sincronizada com `canvas.stage.worldTransform` para projetar quadros
 * editáveis diretamente sobre a cena do Foundry.
 *
 * - Quando outra camada está ativa (tokens, paredes...): `pointer-events: none` (apenas visual).
 * - Quando `BoardSceneLayer` está ativa: `.adv-scene-interactive` habilita edição completa
 *   (arrastar polaroids, puxar fios, soltar documentos, mover/redimensionar a moldura).
 */
import { BOARD_TYPE, MODULE_ID } from "../constants.mjs";
import { buildCardFromDocument } from "../adapters/registry.mjs";
import {
  centeredCardPos, centeredPolaroidPos, mergeBoardView, roundCoord, sortedLegendEntries
} from "../data/board-ops.mjs";
import { getBackstagePage } from "../data/board-store.mjs";
import {
  recordedAddLink, recordedAddNode, recordedDeleteLink, recordedDeleteNodes,
  recordedDeleteZone, recordedHideNode, recordedMoveNodes, recordedRevealNode,
  recordedToggleLock, recordedUpdateZone
} from "../data/recorded-ops.mjs";
import { BoardApp } from "../apps/board-app.mjs";
import { LinkEditor } from "../apps/link-editor.mjs";
import { NodeEditor } from "../apps/node-editor.mjs";
import { BoardInteraction } from "../render/interaction.mjs";
import { BoardRenderer } from "../render/renderer.mjs";
import { bindBoardPresence } from "../net/socket.mjs";
import { extractImageFiles, uploadBoardImage } from "../net/upload.mjs";
import { legendLabel, openLinkedDocument } from "../util.mjs";
import {
  computeFrameBoardView, MIN_PROJECTION_SIZE, worldTransformToCss
} from "./projection-math.mjs";
import { listProjections, removeProjection, updateProjection } from "./projection-store.mjs";

const { OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;

class ProjectionOverlay {
  constructor() {
    this.root = null;
    this.worldEl = null;
    this.scene = null;
    this.interactive = false;
    this.visible = true;
    /** @type {Map<string, object>} */
    this.frames = new Map();
  }

  mount() {
    if (this.root?.isConnected) return;
    const existing = document.getElementById("adv-scene-overlay");
    if (existing) existing.remove();
    const root = document.createElement("div");
    root.id = "adv-scene-overlay";
    root.className = MODULE_ID;
    root.classList.toggle("adv-scene-interactive", this.interactive);
    root.classList.toggle("adv-scene-hidden", !this.visible);
    const world = document.createElement("div");
    world.className = "adv-scene-world";
    root.append(world);
    document.body.append(root);
    this.root = root;
    this.worldEl = world;
  }

  setInteractive(active) {
    this.interactive = !!active;
    this.root?.classList.toggle("adv-scene-interactive", this.interactive);
  }

  setVisible(visible) {
    this.visible = !!visible;
    this.root?.classList.toggle("adv-scene-hidden", !this.visible);
    if (this.visible && this.scene) this.syncScene(this.scene);
  }

  /** Sincroniza a matriz CSS do overlay com `canvas.stage.worldTransform`. */
  syncTransform(wt = canvas?.stage?.worldTransform) {
    if (!this.worldEl) return;
    this.worldEl.style.transform = worldTransformToCss(wt);
  }

  /** Reconstrói/atualiza todas as molduras projetadas da cena atual. */
  syncScene(scene = canvas?.scene) {
    this.scene = scene ?? null;
    if (!this.scene) {
      this.clearFrames();
      return;
    }
    this.mount();
    this.root.classList.toggle("adv-scene-hidden", !this.visible);
    if (!this.visible) {
      this.clearFrames();
      return;
    }

    const projections = listProjections(this.scene);
    const seen = new Set();

    for (const proj of projections) {
      const page = fromUuidSync(proj.boardUuid);
      if (!page || page.type !== BOARD_TYPE) continue;
      if (!page.testUserPermission(game.user, OBSERVER)) continue;
      seen.add(proj.id);

      let frame = this.frames.get(proj.id);
      if (!frame || frame.page !== page) {
        if (frame) this.#destroyFrame(proj.id);
        frame = this.#createFrame(proj, page);
        this.frames.set(proj.id, frame);
        this.worldEl.append(frame.el);
      }
      this.#updateFrame(frame, proj);
    }

    for (const id of [...this.frames.keys()]) {
      if (!seen.has(id)) this.#destroyFrame(id);
    }
    this.syncTransform();
  }

  /** Atualiza qualquer moldura ligada a uma página de quadro (ou aos bastidores dela). */
  syncBoardPage(updatedPage) {
    if (!updatedPage) return;
    for (const frame of this.frames.values()) {
      const bs = this.#canHide(frame.page) ? getBackstagePage(frame.page) : null;
      if (frame.page !== updatedPage && bs !== updatedPage) continue;
      frame.renderer.setEditable(frame.page.isOwner, { canHide: this.#canHide(frame.page), allowDrop: true });
      frame.renderer.sync(this.#mergedData(frame.page));
      this.#renderFrameChrome(frame);
    }
  }

  clearFrames() {
    for (const id of [...this.frames.keys()]) this.#destroyFrame(id);
  }

  teardown() {
    this.clearFrames();
    this.scene = null;
  }

  /* ---------------------------------------- */
  /*  Criação e atualização de cada moldura   */
  /* ---------------------------------------- */

  #canHide(page) {
    return game.user.isGM && page.system.scope !== "backstage";
  }

  #mergedData(page) {
    const bs = this.#canHide(page) ? getBackstagePage(page) : null;
    return mergeBoardView(page.system, bs?.system ?? null, { showBackstage: true });
  }

  #createFrame(proj, page) {
    const abort = new AbortController();
    const el = document.createElement("section");
    el.className = "adv-projection-frame";
    el.dataset.projectionId = proj.id;
    el.dataset.boardUuid = page.uuid;

    const header = document.createElement("header");
    header.className = "adv-proj-header";
    const titleEl = document.createElement("span");
    titleEl.className = "adv-proj-title";
    const actionsEl = document.createElement("div");
    actionsEl.className = "adv-proj-actions";
    header.append(titleEl, actionsEl);

    const stageEl = document.createElement("div");
    stageEl.className = "adv-proj-stage";
    stageEl.tabIndex = 0;

    const legendEl = document.createElement("footer");
    legendEl.className = "adv-proj-legend";

    const resizeHandle = document.createElement("div");
    resizeHandle.className = "adv-proj-resize";
    resizeHandle.title = game.i18n.localize("ALEM_DO_VEU.Scene.ResizeHandle");

    el.append(header, stageEl, legendEl, resizeHandle);

    const canHide = this.#canHide(page);
    const renderer = new BoardRenderer(stageEl, {
      panZoom: false,
      editable: page.isOwner,
      canHide,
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

    const frame = {
      id: proj.id,
      el,
      header,
      titleEl,
      actionsEl,
      stageEl,
      legendEl,
      resizeHandle,
      page,
      proj,
      renderer,
      interaction: null,
      activeLinkType: sortedLegendEntries(page.system.legend)[0]?.[0] ?? "confirmed",
      abort
    };

    const currentLinkType = () => {
      if (frame.activeLinkType && frame.activeLinkType in frame.page.system.legend) return frame.activeLinkType;
      frame.activeLinkType = sortedLegendEntries(frame.page.system.legend)[0]?.[0] ?? "confirmed";
      return frame.activeLinkType;
    };

    frame.interaction = new BoardInteraction(renderer, {
      getActiveLinkStyle: () => frame.page.system.legend[currentLinkType()] ?? { color: "#b3121b", dash: "solid" }
    });

    // Eventos do renderizador -> gravação no documento do quadro (idêntico ao BoardApp!)
    renderer.addEventListener("nodesmove", async e => {
      await recordedMoveNodes(frame.page, e.detail.positions, e.detail.prevPositions);
    });
    renderer.addEventListener("nodeedit", e => {
      NodeEditor.open(frame.page, { nodeId: e.detail.id });
    });
    renderer.addEventListener("nodelocktoggle", async e => {
      await recordedToggleLock(frame.page, e.detail.id);
    });
    renderer.addEventListener("nodesdelete", async e => {
      await recordedDeleteNodes(frame.page, e.detail.ids);
    });
    renderer.addEventListener("nodereveal", async e => {
      await recordedRevealNode(frame.page, e.detail.id);
    });
    renderer.addEventListener("nodehide", async e => {
      await recordedHideNode(frame.page, e.detail.id);
    });
    renderer.addEventListener("nodeopen", async e => {
      await openLinkedDocument(e.detail.uuid);
    });
    renderer.addEventListener("linkcreate", async e => {
      await recordedAddLink(frame.page, { from: e.detail.from, to: e.detail.to, type: currentLinkType() });
    });
    renderer.addEventListener("linkedit", e => {
      LinkEditor.open(frame.page, e.detail.id);
    });
    renderer.addEventListener("linkdelete", async e => {
      await recordedDeleteLink(frame.page, e.detail.id);
    });
    renderer.addEventListener("zoneupdate", async e => {
      await recordedUpdateZone(frame.page, e.detail.id, e.detail.patch, e.detail.prev);
    });
    renderer.addEventListener("zonelocktoggle", async e => {
      const z = frame.page.system.zones?.[e.detail.id];
      if (z) await recordedUpdateZone(frame.page, e.detail.id, { locked: !z.locked }, { locked: Boolean(z.locked) });
    });
    renderer.addEventListener("zonedelete", async e => {
      await recordedDeleteZone(frame.page, e.detail.id);
    });
    renderer.addEventListener("dropdocument", async e => {
      await this.#onDrop(frame, e.detail.event, e.detail.world);
    });

    this.#bindFrameNavigation(frame, abort.signal);
    if (game.user.isGM) this.#bindFrameMoveResize(frame, abort.signal);
    bindBoardPresence(renderer, page.uuid, abort.signal);
    this.#renderFrameChrome(frame);
    renderer.sync(this.#mergedData(page));

    return frame;
  }

  #updateFrame(frame, proj) {
    frame.proj = proj;
    frame.el.style.left = `${proj.x}px`;
    frame.el.style.top = `${proj.y}px`;
    frame.el.style.width = `${proj.width}px`;
    frame.el.style.height = `${proj.height}px`;
    frame.el.style.setProperty("--adv-proj-opacity", String(proj.opacity));
    frame.renderer.setView({ x: proj.viewX, y: proj.viewY, zoom: proj.viewZoom }, { emit: false });
    frame.renderer.sync(this.#mergedData(frame.page));
    this.#renderFrameChrome(frame);
  }

  #renderFrameChrome(frame) {
    const page = frame.page;
    frame.titleEl.textContent = page.name;
    frame.resizeHandle.hidden = !game.user.isGM;

    // Botões do cabeçalho da moldura
    const makeBtn = (icon, title, onClick, extraClass = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `adv-proj-btn ${extraClass}`.trim();
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.innerHTML = `<i class="${icon}"></i>`;
      btn.addEventListener("click", e => { e.stopPropagation(); onClick(); });
      return btn;
    };

    const buttons = [];
    if (page.isOwner) {
      buttons.push(makeBtn(
        "fa-solid fa-camera-retro",
        game.i18n.localize("ALEM_DO_VEU.Toolbar.AddPolaroidTooltip"),
        () => {
          const center = frame.renderer.viewportCenter();
          NodeEditor.open(page, { position: centeredPolaroidPos(center.x, center.y) });
        }
      ));
    } else {
      buttons.push(makeBtn(
        "fa-solid fa-paper-plane",
        game.i18n.localize("ALEM_DO_VEU.Toolbar.SuggestPolaroidTooltip"),
        () => {
          const center = frame.renderer.viewportCenter();
          NodeEditor.open(page, { position: centeredPolaroidPos(center.x, center.y), suggest: true });
        }
      ));
    }

    if (game.user.isGM) {
      buttons.push(makeBtn(
        "fa-solid fa-expand",
        game.i18n.localize("ALEM_DO_VEU.Scene.FitFrame"),
        async () => {
          const merged = this.#mergedData(page);
          const fit = computeFrameBoardView(merged.nodes, frame.proj.width, frame.proj.height);
          await updateProjection(this.scene, frame.id, fit);
        }
      ));
    }

    buttons.push(makeBtn(
      "fa-solid fa-up-right-from-square",
      game.i18n.localize("ALEM_DO_VEU.Scene.OpenWindow"),
      () => BoardApp.open(page)
    ));

    if (game.user.isGM) {
      buttons.push(makeBtn(
        "fa-solid fa-xmark",
        game.i18n.localize("ALEM_DO_VEU.Scene.RemoveProjection"),
        () => removeProjection(this.scene, frame.id),
        "adv-proj-btn-danger"
      ));
    }
    frame.actionsEl.replaceChildren(...buttons);

    // Mini legenda de fios no rodapé da moldura (para escolher o tipo do fio ao puxar na cena)
    const entries = sortedLegendEntries(page.system.legend);
    if (!(frame.activeLinkType in page.system.legend)) {
      frame.activeLinkType = entries[0]?.[0] ?? "confirmed";
    }
    const chips = entries.map(([key, entry]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "adv-legend-chip";
      if (key === frame.activeLinkType) btn.classList.add("active");
      btn.style.setProperty("--adv-chip-color", String(entry.color || "#b3121b"));
      btn.innerHTML = `<span class="adv-legend-line adv-dash-${entry.dash}"></span><span>${foundry.utils.escapeHTML(legendLabel(key, entry))}</span>`;
      btn.addEventListener("click", e => {
        e.stopPropagation();
        frame.activeLinkType = key;
        this.#renderFrameChrome(frame);
      });
      return btn;
    });
    frame.legendEl.replaceChildren(...chips);
  }

  /** Encaminha zoom da roda do mouse e pan com botão direito no fundo vazio para a câmera do Foundry. */
  #bindFrameNavigation(frame, signal) {
    frame.el.addEventListener("wheel", event => {
      if (!canvas?.ready) return;
      event.preventDefault();
      event.delta = event.deltaY;
      canvas._onMouseWheel(event);
    }, { passive: false, signal });

    let panDrag = null;
    frame.stageEl.addEventListener("pointerdown", event => {
      if (event.button !== 2 || !canvas?.ready) return;
      if (event.target.closest?.(".adv-node, .adv-string-group, .adv-link-label")) return;
      panDrag = {
        id: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        px: canvas.stage.pivot.x,
        py: canvas.stage.pivot.y,
        scale: canvas.stage.scale.x || 1,
        moved: false
      };
      frame.stageEl.setPointerCapture(event.pointerId);
    }, { signal });

    frame.stageEl.addEventListener("pointermove", event => {
      if (!panDrag || event.pointerId !== panDrag.id) return;
      const dx = event.clientX - panDrag.sx;
      const dy = event.clientY - panDrag.sy;
      if (!panDrag.moved && Math.hypot(dx, dy) < 4) return;
      panDrag.moved = true;
      canvas.pan({ x: panDrag.px - dx / panDrag.scale, y: panDrag.py - dy / panDrag.scale });
    }, { signal });

    const endPan = event => {
      if (!panDrag || event.pointerId !== panDrag.id) return;
      if (frame.stageEl.hasPointerCapture(event.pointerId)) frame.stageEl.releasePointerCapture(event.pointerId);
      panDrag = null;
    };
    frame.stageEl.addEventListener("pointerup", endPan, { signal });
    frame.stageEl.addEventListener("pointercancel", endPan, { signal });
    frame.stageEl.addEventListener("contextmenu", event => {
      if (!event.target.closest?.(".adv-node, .adv-string-group, .adv-link-label")) event.preventDefault();
    }, { signal });
  }

  /** Mestre arrasta o cabeçalho para mover a moldura na cena ou o canto inferior direito para redimensionar. */
  #bindFrameMoveResize(frame, signal) {
    let moveDrag = null;
    frame.header.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.target.closest?.("button")) return;
      event.preventDefault();
      event.stopPropagation();
      moveDrag = {
        id: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        ox: frame.proj.x,
        oy: frame.proj.y,
        nx: frame.proj.x,
        ny: frame.proj.y,
        scale: canvas?.stage?.scale?.x || 1,
        moved: false
      };
      frame.header.setPointerCapture(event.pointerId);
    }, { signal });

    frame.header.addEventListener("pointermove", event => {
      if (!moveDrag || event.pointerId !== moveDrag.id) return;
      const dx = (event.clientX - moveDrag.sx) / moveDrag.scale;
      const dy = (event.clientY - moveDrag.sy) / moveDrag.scale;
      if (!moveDrag.moved && Math.hypot(dx, dy) < 3) return;
      moveDrag.moved = true;
      moveDrag.nx = roundCoord(moveDrag.ox + dx);
      moveDrag.ny = roundCoord(moveDrag.oy + dy);
      frame.el.style.left = `${moveDrag.nx}px`;
      frame.el.style.top = `${moveDrag.ny}px`;
    }, { signal });

    const endMove = async event => {
      if (!moveDrag || event.pointerId !== moveDrag.id) return;
      const d = moveDrag;
      moveDrag = null;
      if (frame.header.hasPointerCapture(event.pointerId)) frame.header.releasePointerCapture(event.pointerId);
      if (d.moved) await updateProjection(this.scene, frame.id, { x: d.nx, y: d.ny });
    };
    frame.header.addEventListener("pointerup", endMove, { signal });
    frame.header.addEventListener("pointercancel", endMove, { signal });

    // Redimensionar pelo canto inferior direito
    let resizeDrag = null;
    frame.resizeHandle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      resizeDrag = {
        id: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        ow: frame.proj.width,
        oh: frame.proj.height,
        nw: frame.proj.width,
        nh: frame.proj.height,
        scale: canvas?.stage?.scale?.x || 1,
        moved: false
      };
      frame.resizeHandle.setPointerCapture(event.pointerId);
    }, { signal });

    frame.resizeHandle.addEventListener("pointermove", event => {
      if (!resizeDrag || event.pointerId !== resizeDrag.id) return;
      const dx = (event.clientX - resizeDrag.sx) / resizeDrag.scale;
      const dy = (event.clientY - resizeDrag.sy) / resizeDrag.scale;
      if (!resizeDrag.moved && Math.hypot(dx, dy) < 3) return;
      resizeDrag.moved = true;
      resizeDrag.nw = Math.max(MIN_PROJECTION_SIZE.width, roundCoord(resizeDrag.ow + dx));
      resizeDrag.nh = Math.max(MIN_PROJECTION_SIZE.height, roundCoord(resizeDrag.oh + dy));
      frame.el.style.width = `${resizeDrag.nw}px`;
      frame.el.style.height = `${resizeDrag.nh}px`;
    }, { signal });

    const endResize = async event => {
      if (!resizeDrag || event.pointerId !== resizeDrag.id) return;
      const d = resizeDrag;
      resizeDrag = null;
      if (frame.resizeHandle.hasPointerCapture(event.pointerId)) frame.resizeHandle.releasePointerCapture(event.pointerId);
      if (d.moved) await updateProjection(this.scene, frame.id, { width: d.nw, height: d.nh });
    };
    frame.resizeHandle.addEventListener("pointerup", endResize, { signal });
    frame.resizeHandle.addEventListener("pointercancel", endResize, { signal });
  }

  async #onDrop(frame, event, world) {
    const files = extractImageFiles(event.dataTransfer);
    if (files.length) {
      let offset = 0;
      for (const file of files) {
        const path = await uploadBoardImage(file);
        if (!path) continue;
        const card = { kind: "polaroid", img: path, caption: "", uuid: null };
        const pos = centeredCardPos(world.x + offset, world.y + offset, "polaroid");
        offset += 26;
        if (!frame.page.isOwner) {
          NodeEditor.open(frame.page, { kind: "polaroid", position: pos, suggest: true, initial: card });
          return;
        }
        const created = await recordedAddNode(frame.page, { ...pos, ...card });
        if (created) frame.renderer.select("node", created.id);
      }
      return;
    }

    const dragData = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    let doc = null;
    if (dragData?.uuid) doc = await fromUuid(dragData.uuid).catch(() => null);
    else if (dragData?.type) {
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
    if (!frame.page.isOwner) {
      NodeEditor.open(frame.page, { kind, position: pos, suggest: true, initial: card });
      return;
    }
    const created = await recordedAddNode(frame.page, { ...pos, ...card });
    if (created) frame.renderer.select("node", created.id);
  }

  #destroyFrame(id) {
    const frame = this.frames.get(id);
    if (!frame) return;
    frame.abort.abort();
    frame.interaction?.destroy();
    frame.renderer?.destroy();
    frame.el.remove();
    this.frames.delete(id);
  }
}

export const sceneOverlay = new ProjectionOverlay();
