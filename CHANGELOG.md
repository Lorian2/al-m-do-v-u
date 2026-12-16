# Changelog

## [0.1.0] - 2026-12-16

### Fase 0 — Esqueleto
- Manifesto `module.json` para Foundry VTT v14 com tipo de página próprio `alem-do-veu.board` e socket habilitado.
- Modelo de dados `BoardData` (`TypeDataModel`) com `TypedObjectField` para cartões, fios e legenda.
- Renderizador único `BoardRenderer` (cartões Polaroid em DOM + fios com curva catenária em SVG) e matemática pura de pan/zoom.
- Janela principal `BoardApp` (`ApplicationV2`) com barra de zoom, enquadramento automático e persistência local da vista por usuário.
- Ficha `BoardSheet` (`JournalEntryPageHandlebarsSheet`) para visualização e edição dentro do Diário.
- Botão rápido nos controles de cena e API pública em `game.modules.get("alem-do-veu").api`.
- Traduções em português (pt-BR) e inglês (en), temas base Cortiça noir e KULT.
