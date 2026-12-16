# Changelog

## [0.4.0] - 2026-12-16

### Fase 3 — Projeção Editável na Cena
- Camada de interação própria `BoardSceneLayer` (`InteractionLayer`) registrada em `CONFIG.Canvas.layers.alemDoVeu`, com grupo de controles na barra esquerda (`Interagir`, `Projetar quadro`, `Mostrar/ocultar projeções` e `Abrir em janela`).
- Sobreposição DOM sincronizada com `canvas.stage.worldTransform` (`ProjectionOverlay`): usa o mesmo `BoardRenderer` + `BoardInteraction` da janela (com conversão de escala CSS para manter arrasto, fios e drop precisos em qualquer zoom da cena).
- Projeções salvas em `scene.flags["alem-do-veu"].projections` (com exclusão via `ForcedDeletion`), com suporte a mover e redimensionar a moldura na cena, enquadramento automático, encaminhamento de zoom/pan para a câmera do Foundry e atalho "Projetar nesta cena" direto na barra do `BoardApp`.
- Configuração de cliente `showSceneProjections` para cada jogador ocultar ou exibir projeções na cena quando preferir.

## [0.3.0] - 2026-12-16

### Fase 2 — Mesa (Grupo, Pessoais, Bastidores e Sugestões)
- **Seletor e criação de quadros** direto na barra da janela: alterna entre quadros de Grupo e Pessoais; Mestre cria quadros de grupo ou pessoais de qualquer jogador; jogadores criam o próprio quadro pessoal (via `User#query` quando não têm permissão de criar diários).
- **Bastidores (zero vazamento):** cartões e fios ocultos são gravados numa página `backstage` só do Mestre (`ownership.default = NONE`), ligada em `system.backstage`.
- **Controles do Mestre:** Modo Bastidores (novas polaroids, drops e fios nascem ocultos), Prévia dos Jogadores (esconde os bastidores temporariamente no palco), botões individuais de ocultar/revelar em cartões e editores, e "Revelar tudo".
- **Sugestões via `User#query`:** jogadores Observadores podem sugerir polaroids (pelo botão na barra ou soltando um documento da barra lateral); o Mestre confirma via diálogo ou ativa a aprovação automática nas configurações do mundo.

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
