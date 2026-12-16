/**
 * Provas da Fase 0 dentro do cliente real do Foundry V14 (usado por tools/bancada.mjs).
 */
export async function provar({ rodar, dormir, conferir }) {
  const reg = await rodar(() => ({
    hasModel: !!CONFIG.JournalEntryPage.dataModels["alem-do-veu.board"],
    hasApi: !!game.modules.get("alem-do-veu")?.api?.openBoard,
    typeLabel: game.i18n.localize("TYPES.JournalEntryPage.alem-do-veu.board")
  }));
  conferir("dataModel registrado", reg.hasModel, reg);
  conferir("API pública exposta", reg.hasApi, reg);
  conferir("nome do tipo de página traduzido", reg.typeLabel === "Quadro de Investigação", reg.typeLabel);

  // Cria quadro via API, adiciona 2 polaroids + 1 fio, abre a janela e confere o DOM/SVG
  const info = await rodar(async () => {
    const api = game.modules.get("alem-do-veu").api;
    const page = await api.createBoard({ name: "Caso dos Ermos", scope: "group", theme: "cork" });
    await page.update({
      "system.nodes.p1": { kind: "polaroid", x: 0, y: 0, rotation: -2, img: "icons/svg/mystery-man.svg", caption: "Suspeito A", pin: "#b3121b", uuid: null, author: game.user.id, createdAt: 1 },
      "system.nodes.p2": { kind: "polaroid", x: 300, y: 80, rotation: 3, img: "icons/svg/mystery-man.svg", caption: "Local B", pin: "#1f4fa3", uuid: null, author: game.user.id, createdAt: 2 },
      "system.links.l1": { from: "p1", to: "p2", type: "confirmed", label: "", author: game.user.id }
    });
    const app = await api.openBoard(page);
    await new Promise(r => setTimeout(r, 350));
    const el = app.element;
    const nodes = el.querySelectorAll(".adv-node.adv-polaroid").length;
    const links = el.querySelectorAll("svg.adv-strings path.adv-string").length;
    const pathD = el.querySelector("svg.adv-strings path.adv-string")?.getAttribute("d") ?? "";
    const zoom0 = app.renderer.view.zoom;
    el.querySelector('[data-action="zoomIn"]').click();
    const zoom1 = app.renderer.view.zoom;
    // Também abre o diário (modo visualização da ficha BoardSheet) e a ficha em modo edição
    const journalSheet = await page.parent.sheet.render({ force: true, pageId: page.id });
    await new Promise(r => setTimeout(r, 300));
    const openBtn = journalSheet.element.querySelector('.adv-sheet-view [data-action="openBoard"]');
    const viewOpenBtn = !!openBtn;
    // Fecha a janela do quadro e reabre clicando no botão dentro do Diário
    await app.close();
    openBtn?.click();
    await new Promise(r => setTimeout(r, 300));
    const reopenedFromJournal = !!foundry.applications.instances.get(api.BoardApp.idFor(page));
    const editSheet = await page.sheet.render({ force: true });
    await new Promise(r => setTimeout(r, 300));
    const editThemeSelect = !!editSheet.element.querySelector('select[name="system.theme"]');
    return {
      nodeCount: page.system.nodeCount,
      linkCount: page.system.linkCount,
      nodes, links, pathD, zoom0, zoom1, viewOpenBtn, reopenedFromJournal, editThemeSelect
    };
  });
  await dormir(100);
  conferir("page.system conta 2 cartões e 1 fio", info.nodeCount === 2 && info.linkCount === 1, info);
  conferir("BoardApp renderiza 2 polaroids no DOM", info.nodes === 2, info.nodes);
  conferir("BoardApp desenha 1 fio em SVG", info.links === 1 && info.pathD.startsWith("M "), info);
  conferir("botão zoomIn aumenta o zoom", info.zoom1 > info.zoom0, info);
  conferir("BoardSheet modo visualização exibe botão Abrir quadro", info.viewOpenBtn, info);
  conferir("clicar em Abrir quadro no Diário abre BoardApp", info.reopenedFromJournal, info);
  conferir("BoardSheet modo edição renderiza select de tema", info.editThemeSelect, info);
}
