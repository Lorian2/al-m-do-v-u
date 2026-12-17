/**
 * Testes unitários (Node 22+) para a matemática do quadro, manifesto, traduções e templates.
 * Uso: node --test tools/test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { BOARD_TYPE, cardMetricsOf, DEFAULT_LEGEND, MODULE_ID, NODE_KINDS, POLAROID } from "../scripts/constants.mjs";
import {
  centeredPolaroidPos, clampRotation, connectedNeighborhood, extractDocumentCard,
  findConnectedLinkIds, findExistingLink, matchBoardSearch, mergeBoardView,
  nodesInRect, randomRotation, resolveStampVisual, roundCoord, slugifyKey,
  sortedLegendEntries, zoneRectForNodes
} from "../scripts/data/board-ops.mjs";
import { safePngFilename, wrapTextByChars } from "../scripts/render/export-png.mjs";
import {
  ZOOM_MAX, ZOOM_MIN, clampZoom, fitView, isView, nodesBounds, screenToWorld,
  stageScaleOf, wheelFactor, worldToScreen, zoomAt
} from "../scripts/render/viewport.mjs";
import { dashArray, pinPoint, stringMidpoint, stringPath } from "../scripts/render/strings.mjs";
import {
  clampOpacity, computeFrameBoardView, defaultProjectionRect,
  MIN_PROJECTION_SIZE, normalizeProjection, worldTransformToCss
} from "../scripts/scene/projection-math.mjs";
import { normalizeSocketMessage } from "../scripts/net/socket.mjs";
import { buildUploadFilename, isImageFile } from "../scripts/net/upload.mjs";
import { BoardHistory } from "../scripts/data/history.mjs";
import { stripHtml } from "../scripts/adapters/generic.mjs";
import { k4ltAdapter } from "../scripts/adapters/k4lt.mjs";
import {
  buildCardFromDocument, getAdapter, getDocumentCardMeta, getDocumentRelations,
  getSystemBoardDefaults, listAdapters, registerAdapter, unregisterAdapter
} from "../scripts/adapters/registry.mjs";
import { computeRadialPositions } from "../scripts/adapters/web-import.mjs";
import { buildSampleBoardData } from "../scripts/data/starter-board.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, ext));
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

function flattenKeys(obj, prefix = "") {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) keys.push(...flattenKeys(v, p));
    else keys.push(p);
  }
  return keys.sort();
}

test("viewport: clampZoom limita entre ZOOM_MIN e ZOOM_MAX e trata NaN", () => {
  assert.equal(clampZoom(0.01), ZOOM_MIN);
  assert.equal(clampZoom(99), ZOOM_MAX);
  assert.equal(clampZoom(1.5), 1.5);
  assert.equal(clampZoom(Number.NaN), 1);
  assert.equal(clampZoom(Number.POSITIVE_INFINITY), 1);
});

test("viewport: screenToWorld e worldToScreen são inversos", () => {
  const view = { x: 240, y: -85, zoom: 1.75 };
  const w = screenToWorld(view, 512, 300);
  const s = worldToScreen(view, w.x, w.y);
  assert.ok(Math.abs(s.x - 512) < 1e-9);
  assert.ok(Math.abs(s.y - 300) < 1e-9);
});

test("viewport: zoomAt mantém parado o ponto sob o cursor", () => {
  const view = { x: 120, y: 80, zoom: 1 };
  const cursor = { x: 430, y: 290 };
  const before = screenToWorld(view, cursor.x, cursor.y);
  const next = zoomAt(view, cursor.x, cursor.y, 1.5);
  const after = screenToWorld(next, cursor.x, cursor.y);
  assert.ok(Math.abs(after.x - before.x) < 1e-9);
  assert.ok(Math.abs(after.y - before.y) < 1e-9);
  assert.equal(next.zoom, 1.5);
});

test("viewport: wheelFactor aproxima com delta negativo e afasta com positivo", () => {
  assert.ok(wheelFactor(-100) > 1);
  assert.ok(wheelFactor(100) < 1);
  assert.equal(wheelFactor(0), 1);
  // Passo gigante fica limitado
  assert.equal(wheelFactor(-10000), wheelFactor(-240));
  assert.equal(wheelFactor(10000), wheelFactor(240));
});

test("viewport: nodesBounds e fitView centralizam cartões e quadro vazio", () => {
  assert.equal(nodesBounds([], POLAROID), null);
  const empty = fitView(null, 1000, 600);
  assert.deepEqual(empty, { x: 500, y: 300, zoom: 1 });

  const bounds = nodesBounds([{ x: 0, y: 0 }, { x: 500, y: 300 }], POLAROID);
  assert.deepEqual(bounds, { x: 0, y: 0, width: 500 + POLAROID.width, height: 300 + POLAROID.height });

  const fitted = fitView(bounds, 1000, 700);
  // O centro do retângulo dos cartões vai para o centro da tela
  const center = worldToScreen(fitted, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  assert.ok(Math.abs(center.x - 500) < 1e-6);
  assert.ok(Math.abs(center.y - 350) < 1e-6);
});

test("viewport: isView valida formatos", () => {
  assert.equal(isView({ x: 0, y: -10, zoom: 1 }), true);
  assert.equal(isView({ x: 0, y: 0, zoom: 0 }), false);
  assert.equal(isView({ x: Number.NaN, y: 0, zoom: 1 }), false);
  assert.equal(isView(null), false);
});

test("strings: pinPoint, stringPath, stringMidpoint e dashArray", () => {
  const a = pinPoint({ x: 100, y: 200 });
  const b = pinPoint({ x: 400, y: 200 });
  assert.deepEqual(a, { x: 100 + POLAROID.pin.x, y: 200 + POLAROID.pin.y });
  const d = stringPath(a, b);
  assert.match(d, /^M [\d.-]+ [\d.-]+ Q [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+$/);
  const mid = stringMidpoint(a, b);
  assert.equal(mid.x, (a.x + b.x) / 2);
  // Barriga para baixo (y maior que a linha reta)
  assert.ok(mid.y > a.y);
  assert.equal(dashArray("solid"), "");
  assert.equal(dashArray("dashed"), "12 8");
  assert.equal(dashArray("dotted"), "2 7");
});

test("manifesto: estrutura válida para Foundry V14", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8"));
  assert.equal(manifest.id, MODULE_ID);
  assert.equal(manifest.socket, true);
  assert.ok(manifest.documentTypes?.JournalEntryPage?.board);
  assert.equal(`${manifest.id}.board`, BOARD_TYPE);
  for (const rel of [...manifest.esmodules, ...manifest.styles, ...manifest.languages.map(l => l.path)]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Falta arquivo declarado no module.json: ${rel}`);
  }
});

test("traduções: pt-BR e en têm exatamente as mesmas chaves e cobrem a legenda padrão", () => {
  const pt = JSON.parse(fs.readFileSync(path.join(ROOT, "lang/pt-BR.json"), "utf8"));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, "lang/en.json"), "utf8"));
  assert.deepEqual(flattenKeys(pt), flattenKeys(en));
  assert.ok(pt.TYPES?.JournalEntryPage?.[BOARD_TYPE]);
  for (const key of Object.keys(DEFAULT_LEGEND)) {
    assert.ok(pt.ALEM_DO_VEU?.Legend?.[key], `Falta tradução pt-BR da legenda: ${key}`);
  }
});

test("scripts: todos os .mjs passam na verificação de sintaxe do Node", () => {
  const files = walk(path.join(ROOT, "scripts"), ".mjs");
  assert.ok(files.length > 0);
  for (const file of files) {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  }
});

test("templates: cada template tem exatamente um elemento raiz", () => {
  const files = walk(path.join(ROOT, "templates"), ".hbs");
  assert.ok(files.length > 0);
  for (const file of files) {
    const raw = fs.readFileSync(file, "utf8").replace(/\{\{!--[\s\S]*?--\}\}/g, "").trim();
    assert.ok(raw.startsWith("<") && raw.endsWith(">"), `Template sem elemento raiz único: ${path.basename(file)}`);
  }
});

test("board-ops: coordenadas, inclinação e centragem de polaroid", () => {
  assert.equal(roundCoord(12.6), 13);
  assert.equal(roundCoord(Number.NaN), 0);
  assert.equal(clampRotation(45), 30);
  assert.equal(clampRotation(-45), -30);
  assert.equal(clampRotation(-2.34), -2.3);
  assert.equal(randomRotation(() => 0), -4.5);
  assert.equal(randomRotation(() => 1), 4.5);
  assert.deepEqual(centeredPolaroidPos(200, 300), {
    x: Math.round(200 - POLAROID.width / 2),
    y: Math.round(300 - POLAROID.height / 2)
  });
});

test("board-ops: findExistingLink e findConnectedLinkIds", () => {
  const links = {
    l1: { from: "a", to: "b", type: "confirmed" },
    l2: { from: "b", to: "c", type: "suspicion" }
  };
  assert.equal(findExistingLink(links, "a", "b")?.[0], "l1");
  assert.equal(findExistingLink(links, "b", "a")?.[0], "l1");
  assert.equal(findExistingLink(links, "a", "c"), null);
  assert.deepEqual(findConnectedLinkIds(links, "b").sort(), ["l1", "l2"]);
  assert.deepEqual(findConnectedLinkIds(links, "a"), ["l1"]);
  assert.deepEqual(findConnectedLinkIds(links, "z"), []);
});

test("board-ops: extractDocumentCard funciona de forma agnóstica para cada tipo de documento", () => {
  const actor = { name: "Helena Voss", img: "portraits/helena.webp", uuid: "Actor.abc" };
  assert.deepEqual(extractDocumentCard(actor), { img: "portraits/helena.webp", caption: "Helena Voss", uuid: "Actor.abc", pin: "#b3121b" });

  const imgPage = { name: "Foto do beco", type: "image", src: "clues/alley.jpg", uuid: "JournalEntry.j1.JournalEntryPage.p1" };
  assert.equal(extractDocumentCard(imgPage).img, "clues/alley.jpg");

  const scene = { name: "Apartamento 4B", thumb: "scenes/apt-thumb.webp", background: { src: "scenes/apt.webp" }, uuid: "Scene.s1" };
  assert.equal(extractDocumentCard(scene).img, "scenes/apt-thumb.webp");

  const journal = { name: "Dossiê", pages: [{ type: "text" }, { type: "image", src: "clues/doc.png" }], uuid: "JournalEntry.j2" };
  assert.equal(extractDocumentCard(journal).img, "clues/doc.png");

  const textOnly = { name: "Nota", uuid: "JournalEntry.j3" };
  assert.equal(extractDocumentCard(textOnly).img, null);
});

test("board-ops: sortedLegendEntries e slugifyKey", () => {
  const entries = sortedLegendEntries({
    b: { sort: 2 },
    a: { sort: 0 },
    c: { sort: 1 }
  });
  assert.deepEqual(entries.map(([k]) => k), ["a", "c", "b"]);
  assert.equal(slugifyKey("Pista Falsa!", []), "pista-falsa");
  assert.equal(slugifyKey("Pista Falsa!", ["pista-falsa"]), "pista-falsa-2");
  assert.equal(slugifyKey("Áéíõü", []), "aeiou");
  assert.equal(slugifyKey("   ", []), "fio");
});

test("board-ops: mergeBoardView mescla bastidores com hidden=true e respeita showBackstage", () => {
  const pub = {
    theme: "kult",
    legend: { confirmed: { color: "#b3121b", dash: "solid", label: "" } },
    nodes: { p1: { x: 0, y: 0, caption: "Público" } },
    links: {}
  };
  const bs = {
    nodes: { h1: { x: 100, y: 100, caption: "Oculto" } },
    links: { hl1: { from: "p1", to: "h1", type: "confirmed", label: "segredo" } }
  };

  const full = mergeBoardView(pub, bs, { showBackstage: true });
  assert.equal(full.nodes.p1.hidden, false);
  assert.equal(full.nodes.h1.hidden, true);
  assert.equal(full.links.hl1.hidden, true);
  assert.equal(full.hiddenNodeCount, 1);
  assert.equal(full.hiddenLinkCount, 1);

  const playerPreview = mergeBoardView(pub, bs, { showBackstage: false });
  assert.equal("p1" in playerPreview.nodes, true);
  assert.equal("h1" in playerPreview.nodes, false);
  assert.equal("hl1" in playerPreview.links, false);
  assert.equal(playerPreview.hiddenNodeCount, 1);
});

test("viewport: stageScaleOf mede a escala CSS externa do palco", () => {
  assert.deepEqual(stageScaleOf({ width: 600, height: 400 }, 1200, 800), { x: 0.5, y: 0.5 });
  assert.deepEqual(stageScaleOf({ width: 1000, height: 700 }, 1000, 700), { x: 1, y: 1 });
  assert.deepEqual(stageScaleOf({ width: 0, height: 0 }, 0, 0), { x: 1, y: 1 });
});

test("projection-math: normalização, matriz CSS, retângulo padrão e enquadramento", () => {
  assert.equal(clampOpacity(0.05), 0.25);
  assert.equal(clampOpacity(2), 1);
  assert.equal(clampOpacity(Number.NaN), 0.96);

  const norm = normalizeProjection({ boardUuid: "JournalEntry.a.JournalEntryPage.b", x: 10.4, y: -20.6, width: 100, height: 100, opacity: 0.8 });
  assert.equal(norm.width, MIN_PROJECTION_SIZE.width);
  assert.equal(norm.height, MIN_PROJECTION_SIZE.height);
  assert.equal(norm.x, 10);
  assert.equal(norm.y, -21);
  assert.equal(norm.opacity, 0.8);

  assert.equal(worldTransformToCss({ a: 0.75, b: 0, c: 0, d: 0.75, tx: 120.256, ty: -40 }), "matrix(0.75, 0, 0, 0.75, 120.26, -40)");
  assert.equal(worldTransformToCss(null), "matrix(1, 0, 0, 1, 0, 0)");

  const rect = defaultProjectionRect({ x: 0, y: 0, width: 2400, height: 1600 }, { x: 1000, y: 700 }, { width: 800, height: 600 });
  assert.deepEqual(rect, { x: 600, y: 400, width: 800, height: 600 });

  const fit = computeFrameBoardView([{ x: 0, y: 0 }, { x: 400, y: 200 }], 1200, 800);
  assert.ok(fit.viewZoom > 0 && fit.viewZoom <= 1);
  assert.ok(Number.isFinite(fit.viewX) && Number.isFinite(fit.viewY));
});

test("socket: normalizeSocketMessage valida mensagens e ignora eco próprio", () => {
  const board = "JournalEntry.a.JournalEntryPage.b";
  assert.equal(normalizeSocketMessage({ type: "cursor", boardUuid: board, userId: "me", x: 10, y: 20 }, "me"), null);
  assert.deepEqual(
    normalizeSocketMessage({ type: "cursor", boardUuid: board, userId: "u2", x: 10, y: 20 }, "me"),
    { type: "cursor", boardUuid: board, userId: "u2", x: 10, y: 20 }
  );
  assert.equal(normalizeSocketMessage({ type: "cursor", boardUuid: board, userId: "u2", x: Number.NaN, y: 0 }, "me"), null);
  assert.deepEqual(
    normalizeSocketMessage({ type: "ping", boardUuid: board, userId: "u2", x: 50, y: 60, nodeId: "n1" }, "me"),
    { type: "ping", boardUuid: board, userId: "u2", x: 50, y: 60, nodeId: "n1" }
  );
  assert.deepEqual(
    normalizeSocketMessage({ type: "hold", boardUuid: board, userId: "u2", nodeId: "n1" }, "me"),
    { type: "hold", boardUuid: board, userId: "u2", nodeId: "n1" }
  );
  assert.deepEqual(
    normalizeSocketMessage({ type: "reveal", boardUuid: board, userId: "gm", nodeIds: ["n1", "", 42] }, "me"),
    { type: "reveal", boardUuid: board, userId: "gm", nodeIds: ["n1"] }
  );
  assert.equal(normalizeSocketMessage({ type: "reveal", boardUuid: board, userId: "gm", nodeIds: [] }, "me"), null);
  assert.deepEqual(
    normalizeSocketMessage({ type: "showBoard", boardUuid: board, userId: "gm", focusNodeId: "n1" }, "me"),
    { type: "showBoard", boardUuid: board, userId: "gm", focusNodeId: "n1" }
  );
  assert.equal(normalizeSocketMessage({ type: "desconhecido", boardUuid: board, userId: "u2" }, "me"), null);
});

test("board-ops: métricas de cada tipo de cartão, busca sem acento, foco e seleção em retângulo", () => {
  for (const kind of NODE_KINDS) {
    const m = cardMetricsOf(kind);
    assert.ok(m.width > 100 && m.height > 100 && m.pin.x > 0 && m.pin.y > 0);
  }
  const nodes = {
    a: { kind: "polaroid", x: 0, y: 0, caption: "Helena Voss", body: "" },
    b: { kind: "note", x: 300, y: 0, caption: "Horário", body: "Visto às 23h na estação" },
    c: { kind: "question", x: 700, y: 400, caption: "Quem é o líder?", body: "Metrópolis" }
  };
  const links = {
    l1: { from: "a", to: "b", label: "álibi quebrado" }
  };

  // Busca sem acento no corpo e no rótulo do fio
  const s1 = matchBoardSearch(nodes, links, "estacao");
  assert.deepEqual([...s1.nodeIds], ["b"]);
  const s2 = matchBoardSearch(nodes, links, "alibi");
  assert.deepEqual([...s2.linkIds], ["l1"]);
  assert.deepEqual([...s2.nodeIds].sort(), ["a", "b"]);

  // Foco (vizinhança direta)
  const nb = connectedNeighborhood(["a"], links);
  assert.deepEqual([...nb.nodeIds].sort(), ["a", "b"]);
  assert.deepEqual([...nb.linkIds], ["l1"]);

  // Caixa de seleção (marquee)
  assert.deepEqual(nodesInRect(nodes, { x1: -20, y1: -20, x2: 350, y2: 100 }).sort(), ["a", "b"]);
  assert.deepEqual(nodesInRect(nodes, { x1: 680, y1: 380, x2: 920, y2: 600 }), ["c"]);
});

test("export-png: quebra de linhas e nome de arquivo seguro", () => {
  const lines = wrapTextByChars("Uma pista muito importante\nna segunda linha", 12, 5);
  assert.ok(lines.length >= 3 && lines.length <= 5);
  assert.equal(safePngFilename("Caso dos Ermos — Nº 4!"), "caso-dos-ermos-no-4.png");
  assert.equal(safePngFilename("   "), "quadro-investigacao.png");
});

test("adapters: registro, fallback genérico e isolamento de erros", () => {
  assert.equal(getAdapter("sistema-inexistente").id, "generic");
  assert.equal(stripHtml("<p>Olá&nbsp;<strong>mundo</strong>&rsquo;s</p>", 50), "Olá mundo's");

  registerAdapter("teste-sys", {
    defaultTheme: "kult",
    enrichDocumentCard(doc, base) {
      return { ...base, pin: "#1f4fa3", kind: "note", body: "extra" };
    },
    getCardMeta() {
      return [{ label: "Tag", value: "Teste" }];
    }
  });
  assert.ok(listAdapters().includes("teste-sys"));
  assert.equal(getSystemBoardDefaults("teste-sys").defaultTheme, "kult");

  const card = buildCardFromDocument({ name: "X", img: "a.png", uuid: "Actor.1" }, { systemId: "teste-sys" });
  assert.equal(card.kind, "note");
  assert.equal(card.pin, "#1f4fa3");
  assert.equal(card.body, "extra");
  assert.deepEqual(getDocumentCardMeta({ name: "X" }, { systemId: "teste-sys" }), [{ label: "Tag", value: "Teste" }]);

  // Adaptador que lança erro nunca quebra o drop
  registerAdapter("quebrado", {
    enrichDocumentCard() { throw new Error("boom"); },
    getCardMeta() { throw new Error("boom"); }
  });
  const fallback = buildCardFromDocument({ name: "Salvo", img: "a.png", uuid: "Actor.2" }, { systemId: "quebrado" });
  assert.equal(fallback.kind, "polaroid");
  assert.equal(fallback.caption, "Salvo");
  assert.deepEqual(getDocumentCardMeta({ name: "Salvo" }, { systemId: "quebrado" }), []);

  unregisterAdapter("teste-sys");
  unregisterAdapter("quebrado");
});

test("adapters/k4lt: enriquece atores/itens e protege Segredos Obscuros de não-donos", () => {
  registerAdapter("k4lt", k4ltAdapter);
  const pc = {
    documentName: "Actor",
    type: "pc",
    name: "Rebecca Cooper",
    img: "systems/k4lt/assets/rebecca.jpg",
    uuid: "Actor.pc1",
    isOwner: false,
    system: {
      stability: { value: 2, max: 9 },
      conditionObsessed: { state: "checked" }
    },
    items: [
      { type: "occupation", name: "Antiquarian", system: { archetype: "Occultist" } },
      { type: "darksecret", name: "Forbidden Knowledge", system: { description: "<p>Segredo</p>" } },
      { type: "dramatichook", name: "Find the Book", system: { completed: false } },
      { type: "relationship", name: "The Shadow Man", system: { summary: "Knows too much" } }
    ]
  };

  const pcCard = buildCardFromDocument(pc, { systemId: "k4lt", isGM: false });
  assert.equal(pcCard.kind, "polaroid");
  assert.equal(pcCard.caption, "Rebecca Cooper");
  assert.equal(pcCard.pin, "#d49b2a");

  // Outro jogador (não dono) vê ocupação e estabilidade, mas NUNCA o Segredo Obscuro
  const publicMeta = getDocumentCardMeta(pc, { systemId: "k4lt", isGM: false });
  assert.ok(publicMeta.some(m => m.value.includes("Antiquarian")));
  assert.ok(!publicMeta.some(m => m.value.includes("Forbidden Knowledge")));

  // Mestre vê Segredo Obscuro, Gancho Dramático e Condições
  const gmMeta = getDocumentCardMeta(pc, { systemId: "k4lt", isGM: true });
  assert.ok(gmMeta.some(m => m.value.includes("Forbidden Knowledge")));
  assert.ok(gmMeta.some(m => m.value.includes("Find the Book")));

  // Itens narrativos viram tipos de cartão naturais
  const dsCard = buildCardFromDocument({
    documentName: "Item", type: "darksecret", name: "Forbidden Knowledge",
    img: "book.webp", uuid: "Item.ds1", system: { description: "<p>A horrid truth.</p>" }
  }, { systemId: "k4lt" });
  assert.equal(dsCard.kind, "clipping");
  assert.equal(dsCard.body, "A horrid truth.");

  const hookCard = buildCardFromDocument({
    documentName: "Item", type: "dramatichook", name: "Uncover the Cult",
    uuid: "Item.dh1", system: { description: "<p>Follow the ash.</p>" }
  }, { systemId: "k4lt" });
  assert.equal(hookCard.kind, "question");

  const relCard = buildCardFromDocument({
    documentName: "Item", type: "relationship", name: "The Shadow Man",
    uuid: "Item.r1", system: { summary: "Always watching", strength: 2 }
  }, { systemId: "k4lt" });
  assert.equal(relCard.kind, "note");
  assert.equal(relCard.body, "Always watching");

  unregisterAdapter("k4lt");
});

test("starter-board: gera quadro de exemplo bilíngue com os 4 tipos de cartão e bastidores", () => {
  for (const lang of ["pt-BR", "en"]) {
    const sample = buildSampleBoardData(lang, { author: "gm1" });
    const kinds = new Set(Object.values(sample.nodes).map(n => n.kind));
    assert.deepEqual([...kinds].sort(), ["clipping", "note", "polaroid", "question"]);
    for (const link of Object.values(sample.links)) {
      assert.ok(link.from in sample.nodes && link.to in sample.nodes);
      assert.ok(link.type in sample.legend);
    }
    assert.ok(Object.keys(sample.backstage.nodes).length >= 1);
    assert.ok(Object.keys(sample.backstage.links).length >= 1);
  }
});

test("history: BoardHistory suporta undo, redo, limite max e limpa redo em nova ação", async () => {
  const h = new BoardHistory({ max: 2 });
  let value = 0;
  h.push({ label: "a", undo: async () => { value -= 1; }, redo: async () => { value += 1; } });
  value = 1;
  h.push({ label: "b", undo: async () => { value -= 10; }, redo: async () => { value += 10; } });
  value = 11;
  h.push({ label: "c", undo: async () => { value -= 100; }, redo: async () => { value += 100; } });
  value = 111;

  // Limite max=2 descartou "a"
  assert.equal(h.undoCount, 2);
  assert.equal(h.canUndo, true);
  assert.equal(h.canRedo, false);

  await h.undo();
  assert.equal(value, 11);
  assert.equal(h.canRedo, true);

  await h.redo();
  assert.equal(value, 111);
  assert.equal(h.canRedo, false);

  // Nova ação limpa a pilha de redo
  await h.undo();
  assert.equal(h.canRedo, true);
  h.push({ label: "d", undo: async () => {}, redo: async () => {} });
  assert.equal(h.canRedo, false);
});

test("upload: isImageFile e buildUploadFilename geram nomes únicos e seguros", () => {
  assert.equal(isImageFile({ name: "foto.PNG", type: "image/png" }), true);
  assert.equal(isImageFile({ name: "doc.pdf", type: "application/pdf" }), false);
  const name = buildUploadFilename({ name: "Pista Nº 1!.JPEG", type: "image/jpeg" }, {
    now: Date.UTC(2026, 11, 17, 1, 2, 3),
    suffix: "ab12"
  });
  assert.equal(name, "pista-no-1-20261217010203-ab12.jpg");
  const pasted = buildUploadFilename({ name: "", type: "image/webp" }, {
    now: Date.UTC(2026, 11, 17, 1, 2, 3),
    suffix: "xy99"
  });
  assert.equal(pasted, "pista-20261217010203-xy99.webp");
});

test("board-ops: carimbos (resolveStampVisual), busca por carimbo e zoneRectForNodes", () => {
  assert.equal(resolveStampVisual(""), null);
  const dead = resolveStampVisual("dead", (k, fb) => (k.endsWith(".dead") ? "Morto" : fb));
  assert.equal(dead.label, "MORTO");
  assert.equal(dead.isPreset, true);
  const custom = resolveStampVisual("Arconte");
  assert.equal(custom.label, "ARCONTE");
  assert.equal(custom.isPreset, false);

  const search = matchBoardSearch({ a: { caption: "X", body: "", stamp: "missing" } }, {}, "missing");
  assert.deepEqual([...search.nodeIds], ["a"]);

  const zr = zoneRectForNodes([
    { kind: "polaroid", x: 0, y: 0 },
    { kind: "polaroid", x: 300, y: 100 }
  ]);
  assert.ok(zr.x < 0 && zr.y < 0);
  assert.ok(zr.width >= 480 && zr.height >= 314);
});

test("adapters/k4lt + web-import: extrai relacionamentos respeitando permissões e calcula posições radiais", () => {
  registerAdapter("k4lt", k4ltAdapter);
  const pc = {
    documentName: "Actor",
    type: "pc",
    name: "Rebecca Cooper",
    uuid: "Actor.pc1",
    isOwner: false,
    items: [
      {
        type: "relationship",
        name: "The Shadow Man",
        uuid: "Actor.pc1.Item.r1",
        img: "icons/svg/item-bag.svg",
        system: { summary: "Knows too much", link: "Actor.wRi9SqyQiAhllpLR", strength: 2 }
      }
    ]
  };

  // Não-dono não pode raspar relacionamentos privados
  assert.deepEqual(getDocumentRelations(pc, { systemId: "k4lt", isGM: false }), []);

  // Mestre ou Dono extrai a teia completa com linkType pact e targetUuid
  const rels = getDocumentRelations(pc, { systemId: "k4lt", isGM: true });
  assert.equal(rels.length, 1);
  assert.equal(rels[0].targetUuid, "Actor.wRi9SqyQiAhllpLR");
  assert.equal(rels[0].linkType, "pact");
  assert.ok(rels[0].linkLabel.includes("Knows too much"));
  assert.ok(rels[0].linkLabel.includes("2"));

  const pts = computeRadialPositions({ x: 100, y: 200 }, 4, { radius: 200 });
  assert.equal(pts.length, 4);
  for (const pt of pts) {
    const dist = Math.hypot(pt.x - 100, pt.y - 200);
    assert.ok(Math.abs(dist - 200) <= 2);
  }
  unregisterAdapter("k4lt");
});
