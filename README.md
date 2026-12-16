# Além do Véu (`alem-do-veu`)

Quadro de investigação estilo série policial para **Foundry VTT v14**, **sistema agnóstico** e feito com carinho para **KULT: Divindade Perdida** (`k4lt`).

Organize pistas, suspeitos, lugares e teorias como polaroids presas com alfinetes e ligadas por fios que convergem para o mistério central.

## Recursos (planejamento)

- **Fase 0 (concluída):** esqueleto do módulo, tipo de página `alem-do-veu.board` em `JournalEntryPage`, ficha da página no diário, janela principal (`ApplicationV2`) com pan/zoom, renderizador DOM + SVG de polaroids e fios, temas Cortiça noir e KULT, botão nos controles de cena.
- **Fase 1 (concluída):** criar/editar/mover polaroids (imagem ou documento arrastado da barra lateral), puxar fios entre alfinetes com legenda flutuante editável, rótulos nos fios e sincronização por chave entre clientes.
- **Fase 2 (atual):** seletor e criação de quadros (grupo e pessoais), página de bastidores (ocultos só do Mestre, zero vazamento) com revelação individual ou em lote, prévia dos jogadores e sugestões via `User#query`.
- **Fase 3:** projeção editável diretamente na cena.
- **Fase 4:** cursores e ping ao vivo via socket, sons, animação ao revelar e efeitos do tema KULT.
- **Fase 5 (v1.1):** post-its, recortes datilografados, perguntas/hipóteses, seleção múltipla, busca e exportação PNG.
- **Fase 6:** API pública de adaptadores e adaptador leve para `k4lt`.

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
