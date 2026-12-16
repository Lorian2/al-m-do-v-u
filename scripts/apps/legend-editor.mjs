/**
 * Janela para personalizar a legenda de fios do quadro (cores, traços e significados).
 */
import { MODULE_ID, STRING_DASHES } from "../constants.mjs";
import { slugifyKey, sortedLegendEntries } from "../data/board-ops.mjs";
import { saveLegend } from "../data/board-store.mjs";
import { legendLabel } from "../util.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LegendEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-dialog", "adv-legend-editor"],
    tag: "form",
    window: {
      icon: "fa-solid fa-tags",
      resizable: false
    },
    position: { width: 480, height: "auto" },
    actions: {
      addRow: LegendEditor.#onAddRow,
      removeRow: LegendEditor.#onRemoveRow
    },
    form: {
      handler: LegendEditor.#onSubmit,
      closeOnSubmit: true
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/legend-editor.hbs` }
  };

  static open(page) {
    const id = `${MODULE_ID}-legend-editor-${page.id}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new LegendEditor({ id, page });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    const { page, ...rest } = options;
    super(rest);
    this.page = page;
    this.rows = sortedLegendEntries(page.system.legend).map(([key, entry]) => ({
      key,
      label: legendLabel(key, entry),
      color: String(entry.color || "#b3121b"),
      dash: entry.dash
    }));
  }

  get title() {
    return game.i18n.localize("ALEM_DO_VEU.LegendEditor.Title");
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const dashChoices = STRING_DASHES.map(value => ({
      value,
      label: game.i18n.localize(`ALEM_DO_VEU.Dash.${value}`)
    }));
    return Object.assign(context, {
      canRemove: this.rows.length > 1,
      rows: this.rows.map((row, index) => ({
        ...row,
        index,
        dashes: dashChoices.map(d => ({ ...d, selected: d.value === row.dash }))
      }))
    });
  }

  /** Lê o estado atual dos inputs do DOM antes de re-renderizar (adicionar/remover linhas). */
  #readRowsFromDOM() {
    const rowEls = this.element?.querySelectorAll(".adv-legend-row") ?? [];
    if (!rowEls.length) return this.rows;
    return [...rowEls].map(el => ({
      key: el.dataset.key || "",
      label: el.querySelector('[data-field="label"]')?.value ?? "",
      color: el.querySelector('[data-field="color"]')?.value || "#b3121b",
      dash: el.querySelector('[data-field="dash"]')?.value || "solid"
    }));
  }

  static #onAddRow() {
    this.rows = this.#readRowsFromDOM();
    this.rows.push({
      key: "",
      label: game.i18n.localize("ALEM_DO_VEU.LegendEditor.NewLabel"),
      color: "#d49b2a",
      dash: "solid"
    });
    this.render();
  }

  static #onRemoveRow(event, target) {
    this.rows = this.#readRowsFromDOM();
    if (this.rows.length <= 1) return;
    const index = Number(target.dataset.index);
    if (Number.isInteger(index) && index >= 0 && index < this.rows.length) {
      this.rows.splice(index, 1);
      this.render();
    }
  }

  static async #onSubmit() {
    const rows = this.#readRowsFromDOM();
    const usedKeys = rows.map(r => r.key).filter(Boolean);
    const finalEntries = rows.map(row => {
      let key = row.key;
      if (!key) {
        key = slugifyKey(row.label, usedKeys);
        usedKeys.push(key);
      }
      return {
        key,
        label: row.label.trim(),
        color: row.color || "#b3121b",
        dash: row.dash || "solid"
      };
    });
    await saveLegend(this.page, finalEntries);
  }
}
