/**
 * Janela para criar, editar ou sugerir uma Polaroid
 * (imagem, legenda, cor do alfinete, inclinação, documento ligado e visibilidade nos bastidores).
 */
import { DEFAULT_PIN, MODULE_ID } from "../constants.mjs";
import { PIN_COLORS, randomRotation } from "../data/board-ops.mjs";
import { addPolaroid, deleteNode, resolveNodeTarget, updateNode } from "../data/board-store.mjs";
import { requestSuggestPolaroid } from "../net/queries.mjs";
import { openLinkedDocument } from "../util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class NodeEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-dialog", "adv-node-editor"],
    tag: "form",
    window: {
      icon: "fa-solid fa-camera-retro",
      resizable: false
    },
    position: { width: 420, height: "auto" },
    actions: {
      pickPin: NodeEditor.#onPickPin,
      openLinked: NodeEditor.#onOpenLinked,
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

  static open(page, { nodeId = null, position = { x: 0, y: 0 }, hidden = false, suggest = false, initial = null } = {}) {
    const suffix = suggest ? "suggest" : (nodeId ?? "new");
    const id = `${MODULE_ID}-node-editor-${page.id}-${suffix}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new NodeEditor({ id, page, nodeId, position, hidden, suggest, initial });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    const { page, nodeId = null, position = { x: 0, y: 0 }, hidden = false, suggest = false, initial = null, ...rest } = options;
    super(rest);
    this.page = page;
    this.nodeId = nodeId;
    this.createPosition = position;
    this.suggestMode = !!suggest;
    const found = nodeId ? resolveNodeTarget(page, nodeId) : null;
    this.initialHidden = found ? found.hidden : !!hidden;
    this.initialData = found?.node ?? initial ?? null;
    this.uuid = this.initialData?.uuid ?? null;
    this.initialRotation = this.initialData?.rotation != null ? this.initialData.rotation : randomRotation();
  }

  get title() {
    if (this.suggestMode) return game.i18n.localize("ALEM_DO_VEU.NodeEditor.SuggestTitle");
    return game.i18n.localize(this.nodeId ? "ALEM_DO_VEU.NodeEditor.EditTitle" : "ALEM_DO_VEU.NodeEditor.CreateTitle");
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const found = this.nodeId ? resolveNodeTarget(this.page, this.nodeId) : null;
    const node = found?.node ?? this.initialData;
    const linkedDoc = this.uuid ? await fromUuid(this.uuid).catch(() => null) : null;
    const currentPin = String(node?.pin ?? DEFAULT_PIN);
    const canToggleHidden = game.user.isGM && !this.suggestMode && this.page.system.scope !== "backstage";
    return Object.assign(context, {
      isEdit: !!this.nodeId,
      isSuggest: this.suggestMode,
      canToggleHidden,
      hidden: found ? found.hidden : this.initialHidden,
      img: node?.img ?? "",
      caption: node?.caption ?? "",
      pin: currentPin,
      pinColors: PIN_COLORS.map(color => ({ color, active: color.toLowerCase() === currentPin.toLowerCase() })),
      rotation: this.initialRotation,
      uuid: this.uuid,
      linkedName: linkedDoc?.name ?? this.uuid
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const range = this.element.querySelector('input[name="rotation"]');
    const readout = this.element.querySelector("[data-rotation-readout]");
    if (range && readout) {
      range.addEventListener("input", () => { readout.textContent = `${range.value}°`; });
    }
    const colorInput = this.element.querySelector('input[name="pin"]');
    if (colorInput) {
      colorInput.addEventListener("input", () => this.#highlightPinSwatch(colorInput.value));
    }
  }

  #highlightPinSwatch(color) {
    const lower = String(color ?? "").toLowerCase();
    for (const btn of this.element.querySelectorAll(".adv-swatch")) {
      btn.classList.toggle("active", btn.dataset.color?.toLowerCase() === lower);
    }
  }

  static #onPickPin(event, target) {
    const color = target.dataset.color;
    const input = this.element.querySelector('input[name="pin"]');
    if (input && color) {
      input.value = color;
      this.#highlightPinSwatch(color);
    }
  }

  static async #onOpenLinked() {
    if (this.uuid) await openLinkedDocument(this.uuid);
  }

  static #onUnlink() {
    this.uuid = null;
    const hidden = this.element.querySelector('input[name="uuid"]');
    if (hidden) hidden.value = "";
    this.element.querySelector(".adv-linked-box")?.remove();
  }

  static async #onDelete() {
    if (!this.nodeId) return;
    await deleteNode(this.page, this.nodeId);
    await this.close();
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const payload = {
      img: data.img || null,
      caption: data.caption ?? "",
      pin: data.pin || DEFAULT_PIN,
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
      await updateNode(this.page, this.nodeId, payload);
    } else {
      await addPolaroid(this.page, { ...this.createPosition, ...payload });
    }
  }
}
