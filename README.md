# Além do Véu (`alem-do-veu`)

Quadro de investigação estilo série policial para **Foundry VTT v14**, **sistema agnóstico** e feito com carinho para **KULT: Divindade Perdida** (`k4lt`).

Organize pistas, suspeitos, lugares e teorias como polaroids presas com alfinetes e ligadas por fios que convergem para o mistério central.

## Recursos

- **Fase 0 (concluída):** esqueleto do módulo, tipo de página `alem-do-veu.board` em `JournalEntryPage`, ficha da página no diário, janela principal (`ApplicationV2`) com pan/zoom, renderizador DOM + SVG de polaroids e fios, temas Cortiça noir e KULT, botão nos controles de cena.
- **Fase 1 (concluída):** criar/editar/mover polaroids (imagem ou documento arrastado da barra lateral), puxar fios entre alfinetes com legenda flutuante editável, rótulos nos fios e sincronização por chave entre clientes.
- **Fase 2 (concluída):** seletor e criação de quadros (grupo e pessoais), página de bastidores (ocultos só do Mestre, zero vazamento) com revelação individual ou em lote, prévia dos jogadores e sugestões via `User#query`.
- **Fase 3 (concluída):** camada própria na cena (`BoardSceneLayer`) com projeção editável sincronizada ao pan/zoom da cena, redimensionamento e movimentação da moldura, legenda rápida e controle local de visibilidade.
- **Fase 4 (concluída):** cursores ao vivo, indicador de arrasto e ping via socket (`Alt+Clique` ou botão no cartão), sons procedurais Web Audio, animação ao revelar bastidores e tema KULT polido.
- **Fase 5 (concluída):** post-its, recortes datilografados, perguntas/hipóteses, seleção múltipla (`Shift+Clique` e `Shift+Arrastar`) com movimento/exclusão em lote, busca sem acento, modo Focar e exportação em PNG.
- **Fase 6 (concluída — v1.0.0):** API pública de adaptadores (`registerAdapter`, hook `alem-do-veu.ready`), adaptador leve para `k4lt` (metadados no editor respeitando permissões, cartões inteligentes ao arrastar Segredos/Ganchos/Relacionamentos e legenda KULT) e quadro de exemplo pronto ("O Caso da Rua das Cinzas").

## API pública (extensões)

Qualquer módulo pode registrar um adaptador opcional para o seu sistema:

```js
Hooks.once("alem-do-veu.ready", api => {
  api.registerAdapter("meu-sistema", {
    defaultTheme: "cork",
    enrichDocumentCard(doc, baseCard, { user, isGM }) {
      return { ...baseCard, pin: "#1f4fa3" };
    },
    getCardMeta(doc, { user, isGM }) {
      return [{ label: "Tipo", value: doc.type }];
    }
  });
});
```

## Instalação

1. No Foundry VTT v14, abra **Módulos de Complemento → Instalar Módulo**.
2. Em **URL do Manifesto**, cole:
   ```
   https://github.com/Lorian2/al-m-do-v-u/releases/latest/download/module.json
   ```
3. Instale e ative o módulo no mundo.

## Desenvolvimento

- **Testes unitários:** `node --test tools/test.mjs`
- **Pré-visualização fora do Foundry:** `node tools/preview.mjs` → `http://127.0.0.1:5180/tools/preview.html`
- **Publicar no servidor de teste (na pasta pai):** `.\tools\deploy.ps1 -Module alem-do-veu`
- **Lançar versão:** atualize `CHANGELOG.md` e rode `.\tools\release.ps1 X.Y.Z`
