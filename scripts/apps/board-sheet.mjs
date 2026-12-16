/**
 * Ficha da página de diário "alem-do-veu.board":
 * - Modo visualização (dentro do diário): resumo do quadro + botão "Abrir quadro".
 * - Modo edição: configurações básicas da página (tema, escopo, bastidores) + botão "Abrir quadro".
 */
import { MODULE_ID } from "../constants.mjs";
import { BoardApp } from "./board-app.mjs";

const Base = foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet;

export class BoardSheet extends Base {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, "adv-board-sheet"],
    window: {
      icon: "fa-solid fa-thumbtack"
    },
    actions: {
      openBoard: BoardSheet.#onOpenBoard
    }
  };

  static EDIT_PARTS = {
    header: Base.EDIT_PARTS.header,
    content: {
      template: `modules/${MODULE_ID}/templates/sheet-edit.hbs`,
      classes: ["standard-form"]
    },
    footer: Base.EDIT_PARTS.footer
  };

  static VIEW_PARTS = {
    content: {
      template: `modules/${MODULE_ID}/templates/sheet-view.hbs`,
      root: true
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.page.system;
    Object.assign(context, {
      system,
      systemSource: this.page._source.system,
      systemFields: system.schema.fields,
      isGM: game.user.isGM,
      canEdit: this.page.isOwner,
      nodeCount: system.nodeCount,
      linkCount: system.linkCount,
      scopeLabel: game.i18n.localize(`ALEM_DO_VEU.Scope.${system.scope}`),
      themeLabel: game.i18n.localize(`ALEM_DO_VEU.Theme.${system.theme}`)
    });
    return context;
  }

  static #onOpenBoard() {
    BoardApp.open(this.page);
  }
}
