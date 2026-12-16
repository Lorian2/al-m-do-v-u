/**
 * Provas das Fases 0 e 1 dentro do cliente real do Foundry V14 (usado por tools/bancada.mjs).
 */
export async function provar({ rodar, dormir, conferir }) {
  const reg = await rodar(() => ({
    hasModel: !!CONFIG.JournalEntryPage.dataModels["alem-do-veu.board"],
    hasApi: !!game.modules.get("alem-do-veu")?.api?.openBoard,
    hasStore: !!game.modules.get("alem-do-veu")?.api?.store?.addPolaroid,
    typeLabel: game.i18n.localize("TYPES.JournalEntryPage.alem-do-veu.board")
  }));
  conferir("dataModel registrado", reg.hasModel, reg);
  conferir("API pública e store expostos", reg.hasApi && reg.hasStore, reg);
  conferir("nome do tipo de página traduzido", reg.typeLabel === "Quadro de Investigação", reg.typeLabel);

  const info = await rodar(async () => {
    const api = game.modules.get("alem-do-veu").api;
    const { store } = api;
    const page = await api.createBoard({ name: "Caso dos Ermos", scope: "group", theme: "cork" });

    // 1. Criar 2 polaroids via store e abrir BoardApp
    const p1 = await store.addPolaroid(page, { x: 0, y: 0, img: "icons/svg/mystery-man.svg", caption: "Suspeito A", pin: "#b3121b", rotation: -2 });
    const p2 = await store.addPolaroid(page, { x: 300, y: 80, img: "icons/svg/mystery-man.svg", caption: "Local B", pin: "#1f4fa3", rotation: 3 });
    const l1 = await store.addLink(page, { from: p1.id, to: p2.id, type: "confirmed", label: "visto às 23h" });

    // Evita fio duplicado entre o mesmo par (atualiza o tipo do existente)
    const l1Dup = await store.addLink(page, { from: p2.id, to: p1.id, type: "suspicion" });

    const app = await api.openBoard(page);
    await new Promise(r => setTimeout(r, 350));
    const el = app.element;
    const initialNodes = el.querySelectorAll(".adv-node.adv-polaroid").length;
    const initialLinks = el.querySelectorAll("svg.adv-strings .adv-string-group").length;
    const linkLabelText = el.querySelector(".adv-link-label")?.textContent ?? "";
    const zoom0 = app.renderer.view.zoom;
    el.querySelector('[data-action="zoomIn"]').click();
    const zoom1 = app.renderer.view.zoom;

    // 2. Mover cartão via store e atualizar legenda/tema
    await store.moveNode(page, p1.id, 45, 60);
    await store.updateNode(page, p1.id, { caption: "Dr. Helena Voss" });
    await store.setTheme(page, "kult");
    await new Promise(r => setTimeout(r, 150));
    const movedPos = { x: page.system.nodes[p1.id].x, y: page.system.nodes[p1.id].y, caption: page.system.nodes[p1.id].caption };
    const themeApplied = el.querySelector(".adv-stage")?.dataset.theme === "kult";

    // 3. Arrastar um Ator real do sistema (drop) sobre o quadro cria polaroid ligada
    const actor = game.actors.contents[0] ?? null;
    let droppedLinked = false;
    if (actor) {
      const stage = el.querySelector(".adv-stage");
      const rect = stage.getBoundingClientRect();
      const dt = new DataTransfer();
      dt.setData("text/plain", JSON.stringify({ type: "Actor", uuid: actor.uuid }));
      const dropEv = new DragEvent("drop", { bubbles: true, cancelable: true, clientX: rect.left + 200, clientY: rect.top + 200, dataTransfer: dt });
      stage.dispatchEvent(dropEv);
      await new Promise(r => setTimeout(r, 250));
      droppedLinked = Object.values(page.system.nodes).some(n => n.uuid === actor.uuid && n.caption === actor.name);
    }

    // 4. Abrir os 3 editores (NodeEditor, LinkEditor, LegendEditor) e conferir renderização
    const nodeEd = api.NodeEditor.open(page, { nodeId: p1.id });
    const linkEd = api.LinkEditor.open(page, l1.id);
    const legEd = api.LegendEditor.open(page);
    await new Promise(r => setTimeout(r, 300));
    const editorsOk = {
      node: !!nodeEd.element?.querySelector('input[name="caption"]') && !!nodeEd.element?.querySelector('file-picker[name="img"]'),
      link: !!linkEd.element?.querySelector('select[name="type"]') && !!linkEd.element?.querySelector('input[name="label"]'),
      legend: (legEd.element?.querySelectorAll(".adv-legend-row").length ?? 0) === 3
    };
    await nodeEd.close();
    await linkEd.close();
    await legEd.close();

    // 5. Personalizar legenda (adicionar um tipo novo e remover "contradiction" com ForcedDeletion)
    await store.saveLegend(page, [
      { key: "confirmed", label: "Prova", color: "#b3121b", dash: "solid" },
      { key: "oculto", label: "Ritual", color: "#7a1fa3", dash: "dotted" }
    ]);
    await new Promise(r => setTimeout(r, 150));
    const legendKeys = Object.keys(page.system.legend).sort();

    // 6. Excluir polaroid remove também o fio preso a ela (ForcedDeletion)
    const countBeforeDelete = page.system.nodeCount;
    await store.deleteNode(page, p2.id);
    await new Promise(r => setTimeout(r, 150));
    const afterDelete = {
      nodeGone: !(p2.id in page.system.nodes),
      linkGone: !(l1.id in page.system.links),
      nodesDroppedByOne: page.system.nodeCount === countBeforeDelete - 1
    };

    // 7. BoardSheet modo visualização e edição
    const journalSheet = await page.parent.sheet.render({ force: true, pageId: page.id });
    await new Promise(r => setTimeout(r, 250));
    const openBtn = journalSheet.element.querySelector('.adv-sheet-view [data-action="openBoard"]');
    await app.close();
    openBtn?.click();
    await new Promise(r => setTimeout(r, 250));
    const reopenedFromJournal = !!foundry.applications.instances.get(api.BoardApp.idFor(page));
    const editSheet = await page.sheet.render({ force: true });
    await new Promise(r => setTimeout(r, 250));
    const editThemeSelect = !!editSheet.element.querySelector('select[name="system.theme"]');

    return {
      initialNodes, initialLinks, linkLabelText, l1DupUpdated: l1Dup?.updated === true,
      zoom0, zoom1, movedPos, themeApplied, hasActor: !!actor, droppedLinked,
      editorsOk, legendKeys, afterDelete,
      viewOpenBtn: !!openBtn, reopenedFromJournal, editThemeSelect
    };
  });
  await dormir(100);

  conferir("BoardApp renderiza 2 polaroids e 1 fio único (sem duplicata)", info.initialNodes === 2 && info.initialLinks === 1 && info.l1DupUpdated, info);
  conferir("rótulo do fio renderizado no ponto médio", info.linkLabelText === "visto às 23h", info.linkLabelText);
  conferir("botão zoomIn aumenta o zoom", info.zoom1 > info.zoom0, info);
  conferir("moveNode, updateNode e setTheme atualizam o quadro", info.movedPos.x === 45 && info.movedPos.y === 60 && info.movedPos.caption === "Dr. Helena Voss" && info.themeApplied, info);
  if (info.hasActor) conferir("drop de Ator do sistema cria polaroid ligada", info.droppedLinked, info);
  conferir("NodeEditor, LinkEditor e LegendEditor renderizam", info.editorsOk.node && info.editorsOk.link && info.editorsOk.legend, info.editorsOk);
  conferir("saveLegend adiciona e exclui tipos com ForcedDeletion", JSON.stringify(info.legendKeys) === JSON.stringify(["confirmed", "oculto"]), info.legendKeys);
  conferir("deleteNode remove cartão e fios presos com ForcedDeletion", info.afterDelete.nodeGone && info.afterDelete.linkGone && info.afterDelete.nodesDroppedByOne, info.afterDelete);
  conferir("BoardSheet visualização abre BoardApp e edição renderiza tema", info.viewOpenBtn && info.reopenedFromJournal && info.editThemeSelect, info);
}
