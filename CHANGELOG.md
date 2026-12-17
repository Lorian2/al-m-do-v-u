# Changelog

## [1.3.0] - 2026-12-17

### Integração Extra com `k4lt` e Miniatura no Diário
- **Importar teia de Relacionamentos (`k4lt`):** extrai os itens `relationship` de um PJ (respeitando permissão de Dono/Mestre), resolve automaticamente os Atores ligados em `system.link`, reaproveita cartões já existentes, posiciona os novos contatos em leque radial ao redor do personagem e conecta todos por fios de *Pacto / Vínculo* com resumo e força — tudo desfazível num único `Ctrl+Z`. Acessível pelo clique direito no Ator na barra lateral ou pelo botão no `NodeEditor`.
- **Extensível para outros sistemas:** novo gancho opcional `getRelatedDocuments(doc, ctx)` no contrato de adaptadores (`api.getDocumentRelations`, `api.importActorWeb`).
- **Miniatura ao vivo na ficha do Diário (`BoardSheet`):** páginas de quadro dentro do Diário agora exibem uma prévia visual ao vivo do quadro (em modo leitura, sincronizada com atualizações e redimensionamento); clicar na prévia abre a janela interativa completa.

## [1.2.0] - 2026-12-17

### Clima Policial / KULT e Organização em Campanhas Longas
- **Carimbos visuais nos cartões (*Stamps*):** aplique carimbos estilo arquivo policial sobre qualquer cartão — presets prontos (**SUSPEITO**, **MORTO**, **DESAPARECIDO**, **DESCARTADO**, **PERIGO**, **OCULTO**) ou texto livre personalizado no `NodeEditor`. Também aparecem na exportação PNG e entram na busca.
- **Zonas / Áreas de agrupamento no fundo:** crie molduras nomeadas com etiqueta estilo fita crepe atrás dos cartões (ex.: *"Cena do Crime"*, *"Suspeitos"*, *"O Culto"*). Se houver cartões selecionados ao clicar em **Zona**, ela já envolve a seleção automaticamente; arraste pela etiqueta, redimensione pelo canto, trave, edite ou desfaça com `Ctrl+Z`. Também exportadas no PNG.
- **Travar cartões no lugar (`locked`):** botão rápido de cadeado acima do cartão (ou no `NodeEditor`) impede arrastar ou apagar cartões-âncora por acidente, mantendo livre a ligação de fios.
- **Renomear e excluir quadros direto na barra:** botões rápidos ao lado do seletor de quadros para renomear ou apagar o quadro atual (incluindo seus bastidores) sem precisar abrir o Diário.

## [1.1.0] - 2026-12-17

### Agilidade na Mesa
- **Colar imagem (`Ctrl+V`) e arrastar arquivo do PC:** cole prints da área de transferência direto no quadro ou arraste imagens do computador (na janela ou na projeção na cena); o módulo faz upload automático em `worlds/<mundo>/alem-do-veu/` e já prega a Polaroid no cursor.
- **Desfazer / Refazer (`Ctrl+Z` / `Ctrl+Y`):** pilha de histórico por quadro na sessão (com botões na barra) cobrindo criação, movimento em lote, edição, ocultação/revelação e exclusão (restaurando inclusive os fios ligados aos cartões excluídos).
- **Mostrar aos jogadores:** botão para o Mestre abrir o quadro atual na tela de todos os jogadores conectados via socket — se houver um cartão público selecionado, enquadra e dispara ping nele automaticamente (sem nunca vazar bastidores).
- **Atalho global (`Shift+B`) e menu "Pregar no Além do Véu":** atalho configurável nos Controles do Foundry para abrir/fechar o quadro, além de ação de clique direito na barra lateral (Atores, Itens, Diários, Páginas e Cenas) para pregar pistas mesmo com o quadro fechado.

## [1.0.1] - 2026-12-17

### Correção e melhoria na ligação de fios
- **Corrigida sobreposição no alfinete:** a barra de ações rápidas dos cartões agora flutua acima da borda superior do cartão (`bottom: 100%`), deixando o alfinete sempre livre, visível e com área de clique ampliada.
- **Ligar fios sem esforço (3 formas):** além de arrastar o alfinete, agora é possível **clicar no alfinete** (ou no novo botão **Ligar fio** do cartão) e clicar no cartão de destino, ou ativar o **Modo Fio** na barra superior para ligar vários cartões em sequência (`Esc` ou botão direito cancela).

## [1.0.0] - 2026-12-16

### Fase 6 — Extensões, Adaptador KULT (`k4lt`) e Quadro de Exemplo
- **API pública de adaptadores por sistema:** `api.registerAdapter(systemId, adapter)`, `api.unregisterAdapter`, `api.getAdapter`, `api.listAdapters`, `api.buildCardFromDocument`, `api.getDocumentCardMeta` e hook `alem-do-veu.ready` para extensões de terceiros — mantendo o núcleo 100% agnóstico de sistema.
- **Adaptador leve para KULT: Divindade Perdida (`k4lt`):**
  - Arrastar um Ator (`pc`/`npc`) cria Polaroid com alfinete temático (latão para PJ, carmesim para PNJ) sem vazar Segredos Obscuros em cartões públicos.
  - Arrastar Itens narrativos (`darksecret`, `dramatichook`, `relationship`, `disadvantage`) escolhe automaticamente o tipo de cartão natural (Recorte, Hipótese ou Post-it) com resumo em texto puro.
  - O `NodeEditor` exibe metadados do personagem/item vinculado (Ocupação/Arquétipo, Estabilidade, e — apenas para o Dono ou Mestre — Segredos Obscuros, Ganchos Dramáticos, Relacionamentos e Condições).
  - Legenda KULT pré-configurada (`Confirmado`, `Suspeita`, `Contradição`, `Ilusão / Oculto`, `Pacto / Vínculo`) opcional na criação de novos quadros.
- **Quadro de exemplo pronto ("O Caso da Rua das Cinzas"):** criável em 1 clique no diálogo **Novo Quadro** ou por `api.createSampleBoard()`, bilíngue (`pt-BR` / `en`), demonstrando os 4 tipos de cartão, fios com rótulos e uma pista secreta nos bastidores do Mestre.

## [0.6.0] - 2026-12-16

### Fase 5 — v1.1 (Novos Cartões, Seleção Múltipla, Busca, Foco e Exportar PNG)
- **Novos tipos de cartão:** **Post-it** (`note`, cores de papel selecionáveis), **Recorte de jornal / documento datilografado** (`clipping`, manchete + texto longo + miniatura opcional) e **Pergunta / Hipótese central** (`question`, ponto de convergência dos fios). `NodeEditor` unificado com abas de tipo e botões rápidos na barra.
- **Seleção múltipla e edição em lote:** `Shift + Clique` para somar/alternar cartões, `Shift + Arrastar` no fundo vazio para caixa de seleção (`marquee`), arrasto em grupo com atualização dos fios em tempo real (`moveNodes`) e exclusão em lote (`deleteNodes`).
- **Busca e Foco:** busca sem acento em legendas, textos dos cartões e rótulos de fios (`Enter` enquadra os resultados) + botão **Focar** que esmaece cartões e fios não ligados diretamente à seleção.
- **Exportar PNG:** renderiza o quadro público (cartões, fios curvos, rótulos e alfinetes) em `<canvas>` e baixa o arquivo `.png` sem vazar bastidores ocultos.

## [0.5.0] - 2026-12-16

### Fase 4 — Vida (Presença, Ping, Sons, Revelação e Tema KULT)
- **Presença ao vivo via socket (`module.alem-do-veu`):** cursores remotos com nome e cor de cada jogador (com throttle e expiração por inatividade), indicador de quem está arrastando um cartão (`hold`) e **ping** ("olhem aqui") por `Alt+Clique` ou botão no cartão (inclusive para Observadores). Funciona tanto na janela quanto na projeção na cena.
- **Sons procedurais (Web Audio API):** cliques de alfinete na cortiça, estalo de fio, ping e acorde tenso de revelação — respeitando o volume de interface do Foundry e a nova configuração de cliente `enableSounds`.
- **Animação ao revelar pistas:** efeito visual sincronizado entre clientes quando o Mestre revela cartões dos bastidores.
- **Tema KULT — Além do Véu polido:** textura de papel queimado e fendas da Ilusão, polaroids envelhecidas de alto contraste, vinheta escura carmesim e pulsação sutil nos fios (com suporte a `prefers-reduced-motion`).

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
