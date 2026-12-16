/**
 * Configurações de mundo do módulo Além do Véu.
 */
import { MODULE_ID } from "./constants.mjs";

export function registerSettings() {
  game.settings.register(MODULE_ID, "allowPersonalBoards", {
    name: "ALEM_DO_VEU.Settings.AllowPersonalBoards.Name",
    hint: "ALEM_DO_VEU.Settings.AllowPersonalBoards.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "autoAcceptSuggestions", {
    name: "ALEM_DO_VEU.Settings.AutoAcceptSuggestions.Name",
    hint: "ALEM_DO_VEU.Settings.AutoAcceptSuggestions.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
}
