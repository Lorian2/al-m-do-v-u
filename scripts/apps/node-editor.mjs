/**
 * Janela unificada para criar, editar ou sugerir qualquer tipo de cartão:
 * polaroid, post-it (`note`), recorte datilografado (`clipping`) ou pergunta/hipótese (`question`).
 */
import { DEFAULT_NOTE_COLOR, DEFAULT_PIN, DEFAULT_QUESTION_COLOR, MODULE_ID, NODE_KINDS, STAMP_PRESETS } from "../constants.mjs";
import { getDocumentCardMeta, getDocumentRelations } from "../adapters/registry.mjs";
import { importActorWeb } from "../adapters/web-import.mjs";
import { NOTE_COLORS, PIN_COLORS, randomRotation } from "../data/board-ops.mjs";
import { resolveNodeTarget } from "../data/board-store.mjs";
import { recordedAddNode, recordedDeleteNodes, recordedUpdateNode } from "../data/recorded-ops.mjs";
import { requestSuggestPolaroid } from "../net/queries.mjs";
import { openLinkedDocument } from "../util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const KIND_ICONS = {
  polaroid: "fa-solid fa-camera-retro",
  note: "fa-solid fa-note-sticky",
  clipping: "fa-solid fa-newspaper",
  question: "fa-solid fa-circle-question"
};

export class NodeEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-dialog", "adv-node-editor"],
    tag: "form",
    window: {
      icon: "fa-solid fa-thumbtack",
      resizable: false
    },
    position: { width: 440, height: "auto" },
    actions: {
      pickKind: NodeEditor.#onPickKind,
      pickPin: NodeEditor.#onPickPin,
      pickColor: NodeEditor.#onPickColor,
      pickStamp: NodeEditor.#onPickStamp,
      openLinked: NodeEditor.#onOpenLinked,
      importWeb: NodeEditor.#onImportWeb,
      unlink: NodeEditor.#onUnlink,
      deleteNode: NodeEditor.#onDelete
    },
    form: {
      handler: NodeEditor.#onSubmit,
      closeOnSubmit: true
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/node-editor.hbs` }
  };

  static open(page, {
    nodeId = null, kind = "polaroid", position = { x: 0, y: 0 },
    hidden = false, suggest = false, initial = null
  } = {}) {
    const suffix = suggest ? "suggest" : (nodeId ?? `new-${kind}`);
    const id = `${MODULE_ID}-node-editor-${page.id}-${suffix}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new NodeEditor({ id, page, nodeId, kind, position, hidden, suggest, initial });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    const {
      page, nodeId = null, kind = "polaroid", position = { x: 0, y: 0 },
      hidden = false, suggest = false, initial = null, ...rest
    } = options;
    super(rest);
    this.page = page;
    this.nodeId = nodeId;
    this.createPosition = position;
    this.suggestMode = !!suggest;
    const found = nodeId ? resolveNodeTarget(page, nodeId) : null;
    const src = found?.node ?? initial ?? {};
    this.draft = {
      kind: NODE_KINDS.includes(src.kind) ? src.kind : (NODE_KINDS.includes(kind) ? kind : "polaroid"),
      img: src.img ?? "",
      caption: src.caption ?? "",
      body: src.body ?? "",
      color: src.color ? String(src.color) : null,
      pin: String(src.pin ?? DEFAULT_PIN),
      stamp: String(src.stamp ?? ""),
      locked: Boolean(src.locked),
      rotation: src.rotation != null ? Number(src.rotation) : randomRotation(),
      uuid: src.uuid ?? null,
      hidden: found ? found.hidden : !!hidden
    };
  }

  get title() {
    if (this.suggestMode) return game.i18n.localize("ALEM_DO_VEU.NodeEditor.SuggestTitle");
    return game.i18n.localize(this.nodeId ? "ALEM_DO_VEU.NodeEditor.EditTitle" : "ALEM_DO_VEU.NodeEditor.CreateTitle");
  }

  #readDraftFromDOM() {
    const el = this.element;
    if (!el) return;
    const imgEl = el.querySelector('[name="img"]');
    if (imgEl) this.draft.img = imgEl.value ?? "";
    const capEl = el.querySelector('[name="caption"]');
    if (capEl) this.draft.caption = capEl.value ?? "";
    const bodyEl = el.querySelector('[name="body"]');
    if (bodyEl) this.draft.body = bodyEl.value ?? "";
    const colorEl = el.querySelector('[name="color"]');
    if (colorEl) this.draft.color = colorEl.value || null;
    const pinEl = el.querySelector('[name="pin"]');
    if (pinEl) this.draft.pin = pinEl.value || DEFAULT_PIN;
    const stampEl = el.querySelector('[name="stamp"]');
    if (stampEl) this.draft.stamp = stampEl.value ?? "";
    const lockEl = el.querySelector('[name="locked"]');
    if (lockEl) this.draft.locked = Boolean(lockEl.checked);
    const rotEl = el.querySelector('[name="rotation"]');
    if (rotEl) this.draft.rotation = Number(rotEl.value ?? 0);
    const hidEl = el.querySelector('[name="hidden"]');
    if (hidEl) this.draft.hidden = Boolean(hidEl.checked);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const d = this.draft;
    const linkedDoc = d.uuid ? await fromUuid(d.uuid).catch(() => null) : null;
    const linkedMeta = linkedDoc ? getDocumentCardMeta(linkedDoc) : [];
    const relationsCount = (!this.suggestMode && this.page.isOwner && linkedDoc)
      ? getDocumentRelations(linkedDoc).length
      : 0;
    const canToggleHidden = game.user.isGM && !this.suggestMode && this.page.system.scope !== "backstage";
    const defaultCardColor = d.kind === "note" ? DEFAULT_NOTE_COLOR : DEFAULT_QUESTION_COLOR;
    const activeColor = String(d.color || defaultCardColor);
    const colorPalette = d.kind === "note" ? NOTE_COLORS : PIN_COLORS;

    return Object.assign(context, {
      isEdit: !!this.nodeId,
      isSuggest: this.suggestMode,
      canToggleHidden,
      kind: d.kind,
      kinds: NODE_KINDS.map(k => ({
        value: k,
        icon: KIND_ICONS[k],
        label: game.i18n.localize(`ALEM_DO_VEU.CardKind.${k}`),
        active: k === d.kind
      })),
      showImage: d.kind === "polaroid" || d.kind === "clipping",
      showBody: d.kind !== "polaroid",
      showColor: d.kind === "note" || d.kind === "question",
      captionLabel: game.i18n.localize(`ALEM_DO_VEU.NodeEditor.CaptionLabel.${d.kind}`),
      captionPlaceholder: game.i18n.localize(`ALEM_DO_VEU.NodeEditor.CaptionPlaceholder.${d.kind}`),
      bodyLabel: game.i18n.localize(`ALEM_DO_VEU.NodeEditor.BodyLabel.${d.kind}`),
      bodyPlaceholder: game.i18n.localize(`ALEM_DO_VEU.NodeEditor.BodyPlaceholder.${d.kind}`),
      colorLabel: game.i18n.localize(d.kind === "note" ? "ALEM_DO_VEU.NodeEditor.NoteColor" : "ALEM_DO_VEU.NodeEditor.AccentColor"),
      hidden: d.hidden,
      img: d.img,
      caption: d.caption,
      body: d.body,
      color: activeColor,
      cardColors: colorPalette.map(c => ({ color: c, active: c.toLowerCase() === activeColor.toLowerCase() })),
      pin: d.pin,
      pinColors: PIN_COLORS.map(c => ({ color: c, active: c.toLowerCase() === d.pin.toLowerCase() })),
      stamp: d.stamp,
      stampPresets: STAMP_PRESETS.map(p => ({
        key: p.key,
        color: p.color,
        label: game.i18n.localize(`ALEM_DO_VEU.Stamp.${p.key}`),
        active: d.stamp.toLowerCase() === p.key
      })),
      locked: d.locked,
      canLock: !this.suggestMode,
      rotation: d.rotation,
      uuid: d.uuid,
      linkedName: linkedDoc?.name ?? d.uuid,
      linkedMeta,
      relationsCount
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const range = this.element.querySelector('input[name="rotation"]');
    const readout = this.element.querySelector("[data-rotation-readout]");
    if (range && readout) {
      range.addEventListener("input", () => { readout.textContent = `${range.value}°`; });
    }
    const pinInput = this.element.querySelector('input[name="pin"]');
    if (pinInput) {
      pinInput.addEventListener("input", () => this.#highlightSwatches("[data-action='pickPin']", pinInput.value));
    }
    const colorInput = this.element.querySelector('input[name="color"]');
    if (colorInput) {
      colorInput.addEventListener("input", () => this.#highlightSwatches("[data-action='pickColor']", colorInput.value));
    }
    const stampInput = this.element.querySelector('input[name="stamp"]');
    if (stampInput) {
      stampInput.addEventListener("input", () => {
        const lower = stampInput.value.trim().toLowerCase();
        for (const btn of this.element.querySelectorAll("[data-action='pickStamp']")) {
          btn.classList.toggle("active", btn.dataset.stamp === lower);
        }
      });
    }
  }

  #highlightSwatches(selector, color) {
    const lower = String(color ?? "").toLowerCase();
    for (const btn of this.element.querySelectorAll(selector)) {
      btn.classList.toggle("active", btn.dataset.color?.toLowerCase() === lower);
    }
  }

  static #onPickKind(event, target) {
    const next = target.dataset.kind;
    if (!NODE_KINDS.includes(next) || next === this.draft.kind) return;
    this.#readDraftFromDOM();
    this.draft.kind = next;
    // Ao alternar entre nota e pergunta, reinicia a cor para o padrão do tipo escolhido
    this.draft.color = null;
    this.render();
  }

  static #onPickPin(event, target) {
    const color = target.dataset.color;
    const input = this.element.querySelector('input[name="pin"]');
    if (input && color) {
      input.value = color;
      this.draft.pin = color;
      this.#highlightSwatches("[data-action='pickPin']", color);
    }
  }

  static #onPickColor(event, target) {
    const color = target.dataset.color;
    const input = this.element.querySelector('input[name="color"]');
    if (input && color) {
      input.value = color;
      this.draft.color = color;
      this.#highlightSwatches("[data-action='pickColor']", color);
    }
  }

  static #onPickStamp(event, target) {
    const key = target.dataset.stamp ?? "";
    const input = this.element.querySelector('input[name="stamp"]');
    if (!input) return;
    const next = input.value.trim().toLowerCase() === key ? "" : key;
    input.value = next;
    this.draft.stamp = next;
    for (const btn of this.element.querySelectorAll("[data-action='pickStamp']")) {
      btn.classList.toggle("active", btn.dataset.stamp === next && next !== "");
    }
  }

  static async #onOpenLinked() {
    if (this.draft.uuid) await openLinkedDocument(this.draft.uuid);
  }

  static async #onImportWeb() {
    if (!this.draft.uuid || !this.page.isOwner) return;
    const doc = await fromUuid(this.draft.uuid).catch(() => null);
    if (!doc) return;
    await importActorWeb(this.page, doc, { hidden: this.draft.hidden });
    await this.close();
  }

  static #onUnlink() {
    this.draft.uuid = null;
    const hidden = this.element.querySelector('input[name="uuid"]');
    if (hidden) hidden.value = "";
    this.element.querySelector(".adv-linked-box")?.remove();
  }

  static async #onDelete() {
    if (!this.nodeId) return;
    await recordedDeleteNodes(this.page, [this.nodeId], { force: true });
    await this.close();
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const kind = this.draft.kind;
    const payload = {
      kind,
      img: (kind === "polaroid" || kind === "clipping") ? (data.img || null) : null,
      caption: data.caption ?? "",
      body: kind !== "polaroid" ? (data.body ?? "") : "",
      color: (kind === "note" || kind === "question") ? (data.color || null) : null,
      pin: data.pin || DEFAULT_PIN,
      stamp: String(data.stamp ?? "").trim(),
      locked: Boolean(data.locked),
      rotation: Number(data.rotation ?? 0),
      uuid: data.uuid || null
    };
    if (this.suggestMode) {
      await requestSuggestPolaroid(this.page, { ...this.createPosition, ...payload });
      return;
    }
    if (game.user.isGM && this.page.system.scope !== "backstage") {
      payload.hidden = Boolean(data.hidden);
    }
    if (this.nodeId) {
      await recordedUpdateNode(this.page, this.nodeId, payload);
    } else {
      await recordedAddNode(this.page, { ...this.createPosition, ...payload });
    }
  }
}
