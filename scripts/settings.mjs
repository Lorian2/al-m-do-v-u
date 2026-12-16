/**
 * Configurações de mundo e de cliente do módulo Além do Véu.
 */
import { MODULE_ID } from "./constants.mjs";

export function registerSettings({ onShowProjectionsChange = null } = {}) {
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

  game.settings.register(MODULE_ID, "showSceneProjections", {
    name: "ALEM_DO_VEU.Settings.ShowSceneProjections.Name",
    hint: "ALEM_DO_VEU.Settings.ShowSceneProjections.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: value => onShowProjectionsChange?.(Boolean(value))
  });

  game.settings.register(MODULE_ID, "enableSounds", {
    name: "ALEM_DO_VEU.Settings.EnableSounds.Name",
    hint: "ALEM_DO_VEU.Settings.EnableSounds.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });
}
