/**
 * Janela para editar ou excluir um fio (tipo da legenda e rótulo opcional).
 */
import { MODULE_ID } from "../constants.mjs";
import { sortedLegendEntries } from "../data/board-ops.mjs";
import { deleteLink, updateLink } from "../data/board-store.mjs";
import { legendLabel } from "../util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LinkEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-dialog", "adv-link-editor"],
    tag: "form",
    window: {
      icon: "fa-solid fa-diagram-project",
      resizable: false
    },
    position: { width: 380, height: "auto" },
    actions: {
      deleteLink: LinkEditor.#onDelete
    },
    form: {
      handler: LinkEditor.#onSubmit,
      closeOnSubmit: true
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/link-editor.hbs` }
  };

  static open(page, linkId) {
    if (!page.system.links[linkId]) return null;
    const id = `${MODULE_ID}-link-editor-${page.id}-${linkId}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new LinkEditor({ id, page, linkId });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    const { page, linkId, ...rest } = options;
    super(rest);
    this.page = page;
    this.linkId = linkId;
  }

  get title() {
    return game.i18n.localize("ALEM_DO_VEU.LinkEditor.Title");
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const link = this.page.system.links[this.linkId];
    const fromNode = this.page.system.nodes[link?.from];
    const toNode = this.page.system.nodes[link?.to];
    const types = sortedLegendEntries(this.page.system.legend).map(([key, entry]) => ({
      key,
      label: legendLabel(key, entry),
      color: String(entry.color || "#b3121b"),
      selected: key === link?.type
    }));
    const untitled = game.i18n.localize("ALEM_DO_VEU.NodeEditor.Untitled");
    return Object.assign(context, {
      fromName: fromNode?.caption || untitled,
      toName: toNode?.caption || untitled,
      label: link?.label ?? "",
      types
    });
  }

  static async #onDelete() {
    await deleteLink(this.page, this.linkId);
    await this.close();
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    await updateLink(this.page, this.linkId, {
      type: data.type,
      label: data.label ?? ""
    });
  }
}
