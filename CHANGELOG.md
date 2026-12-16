# Changelog

## [0.2.0] - 2026-12-16

### Fase 1 — Polaroids e Fios (MVP)
- Camada de escrita `board-store.mjs` e operações puras `board-ops.mjs` com atualizações por chave (`system.nodes.<id>`) e exclusões com `foundry.data.operators.ForcedDeletion`.
- Interações no quadro (`BoardInteraction`): arrastar polaroids com atualização dos fios em tempo real, puxar fios de alfinete a alfinete com prévia elástica, selecionar/excluir (botões no cartão, barra ou `Delete`), clique duplo e botão direito.
- Arrastar e soltar (drag & drop) agnóstico de documentos da barra lateral (`Actor`, `Item`, `JournalEntry`, `JournalEntryPage`, `Scene`) e URLs de imagem direto para o quadro.
- Editores `ApplicationV2`: `NodeEditor` (com `<file-picker>`, legenda, cores de alfinete, inclinação e documento vinculado), `LinkEditor` (tipo e rótulo no ponto médio) e `LegendEditor` (personalizar cores, traços e significados).
- Painel flutuante da legenda de fios no canto do quadro e alternância rápida de tema (Cortiça noir / KULT).

## [0.1.0] - 2026-12-16

### Fase 0 — Esqueleto
- Manifesto `module.json` para Foundry VTT v14 com tipo de página próprio `alem-do-veu.board` e socket habilitado.
- Modelo de dados `BoardData` (`TypeDataModel`) com `TypedObjectField` para cartões, fios e legenda.
- Renderizador único `BoardRenderer` (cartões Polaroid em DOM + fios com curva catenária em SVG) e matemática pura de pan/zoom.
- Janela principal `BoardApp` (`ApplicationV2`) com barra de zoom, enquadramento automático e persistência local da vista por usuário.
- Ficha `BoardSheet` (`JournalEntryPageHandlebarsSheet`) para visualização e edição dentro do Diário.
- Botão rápido nos controles de cena e API pública em `game.modules.get("alem-do-veu").api`.
- Traduções em português (pt-BR) e inglês (en), temas base Cortiça noir e KULT.
