/**
 * Provas das Fases 0, 1 e 2 dentro do cliente real do Foundry V14 (usado por tools/bancada.mjs).
 */
export async function provar({ rodar, dormir, conferir, usuario }) {
  const reg = await rodar(() => ({
    hasModel: !!CONFIG.JournalEntryPage.dataModels["alem-do-veu.board"],
    hasApi: !!game.modules.get("alem-do-veu")?.api?.openBoard,
    hasStore: !!game.modules.get("alem-do-veu")?.api?.store?.revealNode,
    hasLayer: !!CONFIG.Canvas.layers.alemDoVeu?.layerClass,
    hasSceneApi: !!game.modules.get("alem-do-veu")?.api?.scene?.projectBoardOnScene,
    hasQueries: !!CONFIG.queries["alem-do-veu.suggestPolaroid"] && !!CONFIG.queries["alem-do-veu.createPersonalBoard"],
    typeLabel: game.i18n.localize("TYPES.JournalEntryPage.alem-do-veu.board")
  }));
  conferir("dataModel e camada de cena registrados", reg.hasModel && reg.hasLayer, reg);
  conferir("API pública, store, scene e queries registrados", reg.hasApi && reg.hasStore && reg.hasSceneApi && reg.hasQueries, reg);
  conferir("nome do tipo de página traduzido", reg.typeLabel === "Quadro de Investigação", reg.typeLabel);

  /* ---------- Fluxo do Jogador (Observador) ---------- */
  if (usuario === "jogador") {
    const pInfo = await rodar(async () => {
      const api = game.modules.get("alem-do-veu").api;
      const boards = api.listBoards();
      const app = await api.openBoard();
      await new Promise(r => setTimeout(r, 350));
      const el = app.element;
      const htmlText = el.innerText;
      const hasSuggestBtn = !!el.querySelector('[data-action="suggestPolaroid"]');
      const hasAddBtn = !!el.querySelector('[data-action="addPolaroid"]');
      const hasBackstageBtn = !!el.querySelector('[data-action="toggleHiddenMode"]');
      const hasCreateBoardBtn = !!el.querySelector('[data-action="createBoard"]');
      const leakedSecret = htmlText.includes("Segredo do Culto");
      const visibleCards = el.querySelectorAll(".adv-node.adv-polaroid").length;

      // Abre NodeEditor em modo sugestão clicando no botão
      el.querySelector('[data-action="suggestPolaroid"]')?.click();
      await new Promise(r => setTimeout(r, 250));
      const suggestEd = [...foundry.applications.instances.values()].find(a => a.id?.includes("-suggest"));
      const suggestSubmitOk = !!suggestEd?.element?.querySelector('button[type="submit"] .fa-paper-plane');
      await suggestEd?.close();

      // Projeção na cena (Fase 3): sincroniza cena com projeção pré-semeada e verifica isolamento de segredo + toggle de visibilidade
      const scene = game.scenes.active;
      api.scene.overlay.syncScene(scene);
      const overlay = document.getElementById("adv-scene-overlay");
      const projCards = overlay?.querySelectorAll(".adv-projection-frame .adv-node").length ?? 0;
      const projLeaked = overlay?.innerText?.includes("Segredo do Culto") ?? false;
      await game.settings.set("alem-do-veu", "showSceneProjections", false);
      const hiddenBySetting = overlay?.classList.contains("adv-scene-hidden") ?? false;
      await game.settings.set("alem-do-veu", "showSceneProjections", true);

      // Presença e ping do jogador Observador (Fase 4)
      el.querySelector('[data-card-action="ping"]')?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
      const playerPingRendered = el.querySelectorAll(".adv-ping-ring").length >= 1;

      // Mostrar aos jogadores (v1.1.0): fecha janela, recebe evento showBoard do Mestre e reabre automaticamente
      const publicBoardUuid = app.page.uuid;
      const publicNodeId = Object.keys(app.page.system.nodes)[0];
      await app.close();
      const gmUser = game.users.find(u => u.isGM);
      api.socket.receive({ type: "showBoard", boardUuid: publicBoardUuid, userId: gmUser.id, focusNodeId: publicNodeId });
      await new Promise(r => setTimeout(r, 350));
      const reopenedByShow = foundry.applications.instances.has(api.BoardApp.idFor(boards[0]));

      return {
        boardCount: boards.length,
        hasSuggestBtn, hasAddBtn, hasBackstageBtn, hasCreateBoardBtn,
        leakedSecret, visibleCards, suggestSubmitOk,
        projCards, projLeaked, hiddenBySetting, playerPingRendered, reopenedByShow
      };
    });
    conferir("jogador vê apenas o quadro público (sem bastidores)", pInfo.boardCount === 1 && pInfo.visibleCards === 1, pInfo);
    conferir("segredo dos bastidores não vaza para o jogador", !pInfo.leakedSecret, pInfo);
    conferir("jogador Observador vê botão Sugerir e sem controles de Mestre/Edição", pInfo.hasSuggestBtn && !pInfo.hasAddBtn && !pInfo.hasBackstageBtn && pInfo.hasCreateBoardBtn, pInfo);
    conferir("NodeEditor abre em modo sugestão para Observador", pInfo.suggestSubmitOk, pInfo);
    conferir("projeção na cena exibe só pista pública e respeita showSceneProjections", pInfo.projCards === 1 && !pInfo.projLeaked && pInfo.hiddenBySetting, pInfo);
    conferir("jogador Observador consegue disparar ping num cartão", pInfo.playerPingRendered, pInfo);
    conferir("Mostrar aos jogadores reabre o quadro automaticamente no cliente", pInfo.reopenedByShow, pInfo);
    return;
  }

  /* ---------- Fluxo do Mestre ---------- */
  const info = await rodar(async () => {
    const api = game.modules.get("alem-do-veu").api;
    const { store } = api;
    const page = await api.createBoard({ name: "Caso dos Ermos", scope: "group", theme: "cork" });

    // 1. Criar 2 polaroids públicas + 1 fio único
    const p1 = await store.addPolaroid(page, { x: 0, y: 0, img: "icons/svg/mystery-man.svg", caption: "Suspeito A", pin: "#b3121b", rotation: -2 });
    const p2 = await store.addPolaroid(page, { x: 300, y: 80, img: "icons/svg/mystery-man.svg", caption: "Local B", pin: "#1f4fa3", rotation: 3 });
    const l1 = await store.addLink(page, { from: p1.id, to: p2.id, type: "confirmed", label: "visto às 23h" });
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

    // 2. Mover cartão, atualizar legenda e trocar tema
    await store.moveNode(page, p1.id, 45, 60);
    await store.updateNode(page, p1.id, { caption: "Dr. Helena Voss" });
    await store.setTheme(page, "kult");
    await new Promise(r => setTimeout(r, 150));
    const movedPos = { x: page.system.nodes[p1.id].x, y: page.system.nodes[p1.id].y, caption: page.system.nodes[p1.id].caption };
    const themeApplied = el.querySelector(".adv-stage")?.dataset.theme === "kult";

    // 3. Bastidores (Fase 2): criar cartão oculto e fio oculto tocando cartão público
    const h1 = await store.addPolaroid(page, { x: 520, y: 120, caption: "Cultista Oculto", hidden: true });
    const hl1 = await store.addLink(page, { from: p1.id, to: h1.id, type: "confirmed", label: "cúmplice" });
    await new Promise(r => setTimeout(r, 200));
    const bs = store.getBackstagePage(page);
    const backstageIsolation = {
      hasBackstage: !!bs,
      ownershipNone: bs?.ownership?.default === 0,
      notInPublic: !(h1.id in page.system.nodes) && !(hl1.id in page.system.links),
      inBackstage: (h1.id in bs.system.nodes) && (hl1.id in bs.system.links),
      renderedHiddenCard: el.querySelectorAll(".adv-node.adv-hidden").length === 1,
      renderedHiddenLink: el.querySelectorAll("svg.adv-strings .adv-string-group.adv-hidden").length === 1
    };

    // Prévia dos jogadores esconde os bastidores no palco
    el.querySelector('[data-action="toggleBackstageVisible"]').click();
    await new Promise(r => setTimeout(r, 150));
    const playerPreviewHides = el.querySelectorAll(".adv-node.adv-hidden").length === 0;
    el.querySelector('[data-action="toggleBackstageVisible"]').click();
    await new Promise(r => setTimeout(r, 150));

    // Revelar cartão oculto move para o quadro público; depois revelar fio também funciona
    await store.revealNode(page, h1.id);
    const revealedNodeOk = (h1.id in page.system.nodes) && !(h1.id in bs.system.nodes);
    await store.revealLink(page, hl1.id);
    const revealedLinkOk = (hl1.id in page.system.links) && !(hl1.id in bs.system.links);

    // Ocultar cartão público move cartão + fios ligados para os bastidores
    await store.hideNode(page, h1.id);
    const hiddenAgainOk = !(h1.id in page.system.nodes) && (h1.id in bs.system.nodes) && !(hl1.id in page.system.links) && (hl1.id in bs.system.links);

    // 4. Queries (Fase 2): autoAcceptSuggestions + createPersonalBoard
    await game.settings.set("alem-do-veu", "autoAcceptSuggestions", true);
    const playerUser = game.users.find(u => !u.isGM);
    const suggestRes = await CONFIG.queries["alem-do-veu.suggestPolaroid"]({
      boardUuid: page.uuid,
      card: { x: 100, y: 200, caption: "Sugestão da Jogadora", pin: "#d49b2a" }
    }, { userId: playerUser.id });
    const personalRes = await CONFIG.queries["alem-do-veu.createPersonalBoard"]({
      name: "Caderno da Jogadora",
      theme: "kult"
    }, { userId: playerUser.id });
    const personalPage = personalRes?.uuid ? await fromUuid(personalRes.uuid) : null;
    await new Promise(r => setTimeout(r, 150));
    const switcherOptions = el.querySelectorAll("[data-board-select] option").length;
    const queriesOk = {
      suggestAccepted: suggestRes?.accepted === true && (suggestRes.id in page.system.nodes),
      personalCreated: !!personalPage && personalPage.system.scope === "personal" && personalPage.ownership[playerUser.id] === 3 && personalPage.ownership.default === 0,
      switcherHasBothNotBackstage: switcherOptions === 2
    };

    // 5. Arrastar um Ator real do sistema (drop) sobre o quadro cria polaroid ligada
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

    // 6. Editores (NodeEditor, LinkEditor, LegendEditor)
    const nodeEd = api.NodeEditor.open(page, { nodeId: p1.id });
    const linkEd = api.LinkEditor.open(page, l1.id);
    const legEd = api.LegendEditor.open(page);
    await new Promise(r => setTimeout(r, 300));
    const editorsOk = {
      node: !!nodeEd.element?.querySelector('input[name="caption"]') && !!nodeEd.element?.querySelector('input[name="hidden"]'),
      link: !!linkEd.element?.querySelector('select[name="type"]') && !!linkEd.element?.querySelector('input[name="hidden"]'),
      legend: (legEd.element?.querySelectorAll(".adv-legend-row").length ?? 0) === 3
    };
    await nodeEd.close();
    await linkEd.close();
    await legEd.close();

    // 7. Legenda + exclusão com ForcedDeletion
    await store.saveLegend(page, [
      { key: "confirmed", label: "Prova", color: "#b3121b", dash: "solid" },
      { key: "oculto", label: "Ritual", color: "#7a1fa3", dash: "dotted" }
    ]);
    const legendKeys = Object.keys(page.system.legend).sort();
    const countBeforeDelete = page.system.nodeCount;
    await store.deleteNode(page, p2.id);
    const afterDelete = {
      nodeGone: !(p2.id in page.system.nodes),
      linkGone: !(l1.id in page.system.links),
      nodesDroppedByOne: page.system.nodeCount === countBeforeDelete - 1
    };

    // 8. Projeção editável na cena (Fase 3)
    const controls = api.BoardSceneLayer.prepareSceneControls();
    const activeScene = game.scenes.active;
    const projected = await api.scene.projectBoardOnScene(activeScene, page.uuid, { width: 1000, height: 700, opacity: 0.9 });
    api.scene.overlay.syncScene(activeScene);
    api.scene.overlay.syncTransform({ a: 0.75, b: 0, c: 0, d: 0.75, tx: 100, ty: 50 });
    api.scene.overlay.setInteractive(true);
    const overlayEl = document.getElementById("adv-scene-overlay");
    const frameEl = overlayEl?.querySelector(`[data-projection-id="${projected?.id}"]`);
    const worldTransform = overlayEl?.querySelector(".adv-scene-world")?.style.transform ?? "";
    const projCardsBefore = frameEl?.querySelectorAll(".adv-node").length ?? 0;

    // Atualiza posição da projeção + adiciona polaroid no quadro -> projeção sincroniza ao vivo
    await api.scene.updateProjection(activeScene, projected.id, { x: 250, y: 180 });
    await store.addPolaroid(page, { x: 220, y: 260, caption: "Pista na Cena" });
    await new Promise(r => setTimeout(r, 150));
    const projCardsAfter = frameEl?.querySelectorAll(".adv-node").length ?? 0;

    // Remove projeção da cena com ForcedDeletion
    await api.scene.removeProjection(activeScene, projected.id);
    api.scene.overlay.syncScene(activeScene);
    const projRemoved = !document.querySelector(`[data-projection-id="${projected?.id}"]`) && api.scene.listProjections(activeScene).length === 0;

    const sceneProjectionOk = {
      controlsOk: controls?.name === "alemDoVeu" && !!controls.tools?.interact && !!controls.tools?.project && !!controls.tools?.openWindow,
      mounted: !!frameEl && overlayEl.classList.contains("adv-scene-interactive"),
      transformSynced: worldTransform === "matrix(0.75, 0, 0, 0.75, 100, 50)",
      liveSyncedCard: projCardsAfter === projCardsBefore + 1,
      removed: projRemoved
    };

    // 9. Presença ao vivo via socket: cursor, cursorLeave, ping, hold e animação de revelação (Fase 4)
    api.socket.receive({ type: "cursor", boardUuid: page.uuid, userId: playerUser.id, x: 180, y: 140 });
    const cursorShown = !!el.querySelector(`.adv-remote-cursor[data-user-id="${playerUser.id}"]`);
    api.socket.receive({ type: "cursorLeave", boardUuid: page.uuid, userId: playerUser.id });
    const cursorCleared = !el.querySelector(`.adv-remote-cursor[data-user-id="${playerUser.id}"]`);

    api.socket.receive({ type: "ping", boardUuid: page.uuid, userId: playerUser.id, x: 50, y: 50, nodeId: p1.id });
    const pingShown = el.querySelectorAll(".adv-ping-ring").length >= 1 && !!el.querySelector(`.adv-node[data-node-id="${p1.id}"].adv-pinged`);

    api.socket.receive({ type: "hold", boardUuid: page.uuid, userId: playerUser.id, nodeId: p1.id });
    const holdShown = !!el.querySelector(`.adv-node[data-node-id="${p1.id}"].adv-remote-held .adv-hold-badge`);
    api.socket.receive({ type: "hold", boardUuid: page.uuid, userId: playerUser.id, nodeId: null });
    const holdCleared = !el.querySelector(`.adv-node[data-node-id="${p1.id}"].adv-remote-held`);

    api.socket.receive({ type: "reveal", boardUuid: page.uuid, userId: playerUser.id, nodeIds: [p1.id] });
    const revealAnimated = !!el.querySelector(`.adv-node[data-node-id="${p1.id}"].adv-just-revealed`);

    const presenceOk = { cursorShown, cursorCleared, pingShown, holdShown, holdCleared, revealAnimated };

    // 10. Fase 5 (v1.1): post-it, recorte, pergunta, seleção múltipla, busca, foco e exportar PNG
    const nNote = await store.addNode(page, { kind: "note", x: -220, y: 180, caption: "Lembrete", body: "Conferir alibi na estação", color: "#f3dc7a" });
    const nClip = await store.addNode(page, { kind: "clipping", x: 40, y: 340, caption: "Gazeta Nocturna", body: "Incêndio no depósito abandonado" });
    const nQuest = await store.addNode(page, { kind: "question", x: 360, y: 320, caption: "Quem invocou o Arconte?", body: "Ponto central" });
    await store.addLink(page, { from: nNote.id, to: nQuest.id, type: "confirmed", label: "pista chave" });
    await new Promise(r => setTimeout(r, 200));

    const kindsRendered = {
      note: !!el.querySelector(`.adv-node.adv-note[data-node-id="${nNote.id}"]`),
      clipping: !!el.querySelector(`.adv-node.adv-clipping[data-node-id="${nClip.id}"]`),
      question: !!el.querySelector(`.adv-node.adv-question[data-node-id="${nQuest.id}"]`)
    };

    // Seleção múltipla + movimento em lote (moveNodes)
    app.renderer.selectNodes([nNote.id, nClip.id]);
    await new Promise(r => setTimeout(r, 120));
    const multiSelectedCount = el.querySelectorAll(".adv-node.adv-selected").length;
    await store.moveNodes(page, { [nNote.id]: { x: -200, y: 200 }, [nClip.id]: { x: 60, y: 360 } });
    const batchMoved = page.system.nodes[nNote.id].x === -200 && page.system.nodes[nClip.id].x === 60;

    // Busca sem acento + modo Focar
    app.renderer.setSearchQuery("estacao");
    const searchMatchOk = el.querySelector(`.adv-node[data-node-id="${nNote.id}"]`)?.classList.contains("adv-search-match")
      && el.querySelector(`.adv-node[data-node-id="${nClip.id}"]`)?.classList.contains("adv-dimmed");
    app.renderer.setSearchQuery("");

    app.renderer.selectNode(nNote.id);
    app.renderer.setFocusMode(true);
    const focusDimmedUnrelated = !el.querySelector(`.adv-node[data-node-id="${nQuest.id}"]`)?.classList.contains("adv-dimmed")
      && el.querySelector(`.adv-node[data-node-id="${nClip.id}"]`)?.classList.contains("adv-dimmed");
    app.renderer.setFocusMode(false);

    // Exportar para canvas PNG
    const pngCanvas = await api.renderBoardToCanvas(page.system);
    const pngOk = pngCanvas.width > 200 && pngCanvas.height > 200 && pngCanvas.toDataURL("image/png").startsWith("data:image/png;base64,");

    // Exclusão em lote (deleteNodes)
    await store.deleteNodes(page, [nNote.id, nClip.id]);
    const batchDeleted = !(nNote.id in page.system.nodes) && !(nClip.id in page.system.nodes);

    const v11Ok = {
      ...kindsRendered,
      multiSelectedCount: multiSelectedCount === 2,
      batchMoved,
      searchMatchOk,
      focusDimmedUnrelated,
      pngOk,
      batchDeleted
    };

    // 11. Fase 6 + UX de fios (v1.0.1): alfinete livre dos ícones + clique-para-ligar + adaptadores + exemplo
    const firstCardEl = el.querySelector(`.adv-node[data-node-id="${p1.id}"]`);
    const pinRect = firstCardEl?.querySelector(".adv-pin")?.getBoundingClientRect();
    const actRect = firstCardEl?.querySelector(".adv-card-actions")?.getBoundingClientRect();
    const pinClearOfActions = !!pinRect && !!actRect && (actRect.bottom <= pinRect.top + 2);

    // Testa clique-para-ligar pelo botão "Ligar fio" no cartão (p1 -> nQuest)
    const linksBeforeClickLink = page.system.linkCount;
    const linkBtn = firstCardEl?.querySelector('[data-card-action="link"]');
    const targetCardEl = el.querySelector(`.adv-node[data-node-id="${nQuest.id}"]`);
    linkBtn?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    targetCardEl?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 200));
    const clickToLinkCreated = page.system.linkCount === linksBeforeClickLink + 1;

    const activeAdapter = api.getAdapter();
    const expectedAdapterId = game.system.id === "k4lt" ? "k4lt" : "generic";
    let actorMetaRendered = true;
    let k4ltItemDropOk = true;
    if (game.system.id === "k4lt" && actor) {
      const linkedEntry = Object.entries(page.system.nodes).find(([, n]) => n.uuid === actor.uuid);
      if (linkedEntry) {
        const [linkedId, linkedNode] = linkedEntry;
        const metaEd = api.NodeEditor.open(page, { nodeId: linkedId });
        await new Promise(r => setTimeout(r, 250));
        const metaItems = metaEd.element?.querySelectorAll(".adv-linked-meta-item").length ?? 0;
        actorMetaRendered = metaItems >= 1 && String(linkedNode.pin).toLowerCase() === "#d49b2a";
        await metaEd.close();
      } else {
        actorMetaRendered = false;
      }
      const dsItem = actor.items?.find(i => i.type === "darksecret") ?? null;
      if (dsItem) {
        const dsCard = api.buildCardFromDocument(dsItem);
        k4ltItemDropOk = dsCard?.kind === "clipping" && dsCard.body.length > 0;
      }
    }

    const sampleBoard = await api.createSampleBoard({ scope: "group", theme: "kult" });
    const sampleBs = store.getBackstagePage(sampleBoard);
    const sampleKinds = new Set(Object.values(sampleBoard.system.nodes).map(n => n.kind));

    // 12. Agilidade na mesa (v1.1.0): Keybinding, Undo/Redo com restauração de fios e Pregar no Além do Véu
    const keybindingOk = game.keybindings.actions.has("alem-do-veu.toggleBoard");
    const hist = api.historyFor(page.uuid);
    const beforeDelCount = page.system.nodeCount;
    const beforeDelLinks = page.system.linkCount;
    await api.recorded.recordedDeleteNodes(page, [nQuest.id]);
    const deletedViaRecorded = !(nQuest.id in page.system.nodes) && page.system.linkCount < beforeDelLinks;
    await hist.undo();
    const undoneRestored = (nQuest.id in page.system.nodes) && page.system.nodeCount === beforeDelCount && page.system.linkCount === beforeDelLinks;
    await hist.redo();
    const redoneDeleted = !(nQuest.id in page.system.nodes);

    let pinContextOk = true;
    if (actor) {
      const pinned = await api.pinDocumentToBoard(actor, { board: page });
      pinContextOk = !!pinned && (pinned.id in page.system.nodes) && page.system.nodes[pinned.id].uuid === actor.uuid;
    }

    // 13. Clima policial / organização (v1.2.0): carimbos, trava de cartão, zonas de fundo e renomear/excluir quadro
    await store.updateNode(page, p1.id, { stamp: "dead", locked: true });
    await new Promise(r => setTimeout(r, 150));
    const stampRendered = el.querySelector(`.adv-node[data-node-id="${p1.id}"] .adv-stamp`)?.textContent === "MORTO";
    const lockedBefore = { x: page.system.nodes[p1.id].x, y: page.system.nodes[p1.id].y };
    await store.moveNodes(page, { [p1.id]: { x: 999, y: 999 } });
    await store.deleteNodes(page, [p1.id]);
    const lockProtected = (p1.id in page.system.nodes)
      && page.system.nodes[p1.id].x === lockedBefore.x
      && page.system.nodes[p1.id].y === lockedBefore.y;

    const z1 = await api.recorded.recordedAddZone(page, { x: -40, y: -40, width: 520, height: 340, label: "Cena do Crime", color: "#b3121b" });
    await new Promise(r => setTimeout(r, 150));
    const zoneRendered = !!el.querySelector(`.adv-zone[data-zone-id="${z1.id}"]`);
    const pngWithZonesAndStamp = await api.renderBoardToCanvas(page.system);
    const pngV12Ok = pngWithZonesAndStamp.width > 200 && pngWithZonesAndStamp.toDataURL("image/png").startsWith("data:image/png;base64,");
    await api.recorded.recordedDeleteZone(page, z1.id);
    const zoneDeleted = !(z1.id in page.system.zones);
    await hist.undo();
    const zoneRestored = z1.id in page.system.zones;

    // Renomear e excluir quadro (usa o quadro de exemplo para não fechar o quadro do teste)
    await store.renameBoard(sampleBoard, "Caso Renomeado");
    const boardRenamed = sampleBoard.name === "Caso Renomeado";
    const sampleId = sampleBoard.id;
    await store.deleteBoard(sampleBoard);
    const boardDeleted = !sampleBoard.parent?.pages?.has(sampleId);

    // 14. Integração extra k4lt + miniatura ao vivo no Diário (v1.3.0)
    let k4ltWebImportOk = true;
    if (game.system.id === "k4lt" && actor) {
      const webPage = await api.createBoard({ name: "Teia Teste", scope: "group", theme: "kult" });
      const webRes = await api.importActorWeb(webPage, actor);
      const webHist = api.historyFor(webPage.uuid);
      const createdBoth = !!webRes && webRes.nodesAdded >= 2 && webRes.linksAdded >= 1;
      await webHist.undo();
      const undoneAll = webPage.system.nodeCount === 0 && webPage.system.linkCount === 0;
      k4ltWebImportOk = createdBoth && undoneAll;
      await store.deleteBoard(webPage);
    }

    // Abre o Diário na página do quadro e verifica a miniatura ao vivo renderizada
    let journalPreviewOk = false;
    if (page.parent?.sheet) {
      await page.parent.sheet.render({ force: true, pageId: page.id });
      await new Promise(r => setTimeout(r, 350));
      const previewNodes = page.parent.sheet.element?.querySelectorAll(".adv-sheet-preview-stage .adv-node").length ?? 0;
      journalPreviewOk = previewNodes === page.system.nodeCount;
      await page.parent.sheet.close();
    }

    const v12Ok = {
      stampRendered,
      lockProtected,
      zoneRendered,
      pngV12Ok,
      zoneDeleted,
      zoneRestored,
      boardRenamed,
      boardDeleted,
      k4ltWebImportOk,
      journalPreviewOk
    };

    const phase6Ok = {
      pinClearOfActions,
      clickToLinkCreated,
      adapterActive: activeAdapter?.id === expectedAdapterId,
      k4ltRegistered: api.listAdapters().includes("k4lt"),
      actorMetaRendered,
      k4ltItemDropOk,
      sampleBoardCreated: sampleKinds.size === 4 && sampleBoard.system.linkCount >= 4,
      sampleBackstageIsolated: !!sampleBs && sampleBs.ownership.default === 0 && sampleBs.system.nodeCount >= 1,
      keybindingOk,
      undoRedoOk: deletedViaRecorded && undoneRestored && redoneDeleted,
      pinContextOk,
      ...v12Ok
    };

    return {
      initialNodes, initialLinks, linkLabelText, l1DupUpdated: l1Dup?.updated === true,
      zoom0, zoom1, movedPos, themeApplied,
      backstageIsolation, playerPreviewHides, revealedNodeOk, revealedLinkOk, hiddenAgainOk,
      queriesOk, hasActor: !!actor, droppedLinked, editorsOk, legendKeys, afterDelete, sceneProjectionOk, presenceOk, v11Ok, phase6Ok
    };
  });
  await dormir(100);

  conferir("BoardApp renderiza 2 polaroids e 1 fio único", info.initialNodes === 2 && info.initialLinks === 1 && info.l1DupUpdated, info);
  conferir("rótulo do fio renderizado no ponto médio", info.linkLabelText === "visto às 23h", info.linkLabelText);
  conferir("botão zoomIn aumenta o zoom", info.zoom1 > info.zoom0, info);
  conferir("moveNode, updateNode e setTheme atualizam o quadro", info.movedPos.x === 45 && info.movedPos.y === 60 && info.movedPos.caption === "Dr. Helena Voss" && info.themeApplied, info);
  conferir("bastidores isolados (ownership=0, zero vazamento) e renderizados para o Mestre", Object.values(info.backstageIsolation).every(Boolean), info.backstageIsolation);
  conferir("prévia dos jogadores esconde bastidores no palco", info.playerPreviewHides, info.playerPreviewHides);
  conferir("revealNode, revealLink e hideNode movem entre público e bastidores", info.revealedNodeOk && info.revealedLinkOk && info.hiddenAgainOk, { rN: info.revealedNodeOk, rL: info.revealedLinkOk, hA: info.hiddenAgainOk });
  conferir("queries de sugestão e quadro pessoal + seletor de quadros funcionam", Object.values(info.queriesOk).every(Boolean), info.queriesOk);
  if (info.hasActor) conferir("drop de Ator do sistema cria polaroid ligada", info.droppedLinked, info);
  conferir("editores renderizam com controles de visibilidade do Mestre", info.editorsOk.node && info.editorsOk.link && info.editorsOk.legend, info.editorsOk);
  conferir("saveLegend e deleteNode aplicam ForcedDeletion", JSON.stringify(info.legendKeys) === JSON.stringify(["confirmed", "oculto"]) && Object.values(info.afterDelete).every(Boolean), { legendKeys: info.legendKeys, afterDelete: info.afterDelete });
  conferir("projeção editável na cena monta, acompanha transform, sincroniza e remove", Object.values(info.sceneProjectionOk).every(Boolean), info.sceneProjectionOk);
  conferir("presença ao vivo (cursor, ping, hold e animação de revelação)", Object.values(info.presenceOk).every(Boolean), info.presenceOk);
  conferir("v1.1: post-it, recorte, pergunta, seleção múltipla, busca, foco e PNG", Object.values(info.v11Ok).every(Boolean), info.v11Ok);
  conferir("Fase 6: adaptador do sistema, metadados k4lt e quadro de exemplo com bastidores", Object.values(info.phase6Ok).every(Boolean), info.phase6Ok);
}
