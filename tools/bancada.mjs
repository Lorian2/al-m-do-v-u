/**
 * Bancada local: sobe o cliente real do Foundry V14 + sistema (padrão: k4lt) com um mundo falso
 * para testar o Além do Véu sem tocar no servidor. Requer ../_referencia/bancada/{cache,packs}.
 *
 * Uso: node tools/bancada.mjs [sistema=k4lt] [usuario=gm|jogador]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MODULO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAIZ = path.resolve(MODULO, "..");
const [, , sistema = "k4lt", usuario = "gm"] = process.argv;
const cache = path.join(RAIZ, "_referencia/bancada/cache");
const dados = path.join(RAIZ, "_referencia/bancada/packs", sistema);
const ler = f => JSON.parse(fs.readFileSync(path.join(dados, f), "utf8").replace(/^\uFEFF/, ""));
const manifesto = ler("system.json");
const modelo = fs.existsSync(path.join(dados, "template.json")) ? ler("template.json") : null;
const modulo = JSON.parse(fs.readFileSync(path.join(MODULO, "module.json"), "utf8"));
const TIPOS = { gm: 4, jogador: 1 };
const MIME = {
  ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".hbs": "text/plain"
};

const tiposDe = doc => {
  const doManifesto = Object.fromEntries(Object.keys(manifesto.documentTypes?.[doc] ?? {}).map(t => [t, {}]));
  const doModulo = Object.fromEntries(Object.keys(modulo.documentTypes?.[doc] ?? {}).map(t => [`${modulo.id}.${t}`, {}]));
  const doModelo = {};
  for (const t of modelo?.[doc]?.types ?? []) {
    const { templates = [], ...campos } = modelo[doc][t] ?? {};
    doModelo[t] = Object.assign({}, ...templates.map(n => modelo[doc].templates[n]), campos);
  }
  return { base: {}, ...doManifesto, ...doModulo, ...doModelo };
};

const soBase = Object.fromEntries(["AmbientLight", "AmbientSound", "Drawing", "Level", "Note", "Tile", "Wall"].map(t => [t, { base: {} }]));
const model = {
  ...soBase,
  ActiveEffect: tiposDe("ActiveEffect"), ActorDelta: { base: {} }, Adventure: { base: {} },
  Card: { base: {} }, Cards: { deck: {}, hand: {}, pile: {} }, ChatMessage: tiposDe("ChatMessage"),
  Combat: tiposDe("Combat"), Combatant: tiposDe("Combatant"), CombatantGroup: { base: {} },
  FogExploration: { base: {} },
  Folder: Object.fromEntries(["Actor", "Adventure", "Cards", "Item", "JournalEntry", "Macro", "Playlist", "RollTable", "Scene", "Compendium"].map(t => [t, {}])),
  JournalEntry: { base: {} }, JournalEntryCategory: { base: {} },
  JournalEntryPage: { image: {}, pdf: {}, text: {}, video: {}, ...tiposDe("JournalEntryPage") },
  Macro: { script: {}, chat: {} }, Playlist: { base: {} }, PlaylistSound: { base: {} },
  Region: { base: {} }, RegionBehavior: tiposDe("RegionBehavior"), RollTable: { base: {} },
  Scene: { base: {} }, Setting: { base: {} }, TableResult: { text: {}, document: {} },
  Token: { base: {} }, User: { base: {} }, Actor: tiposDe("Actor"), Item: tiposDe("Item")
};
const pacote = (m, extra) => ({
  ...m, ...extra, active: true, availability: 0, locked: false, exclusive: false, owned: false,
  tags: [], hasStorage: false,
  languages: (m.languages ?? []).map(l => ({ ...l, path: `${extra.pasta}/${l.path}` })),
  packs: []
});
const uid = { gm: "gmgmgmgmgmgmgmgm", jogador: "jogadorjogadorjj" };

const atores = fs.existsSync(path.join(dados, "atores.json")) ? ler("atores.json") : [];
const primeiroAtor = atores[0] ? { ...atores[0], folder: null, ownership: { default: 3 }, _stats: undefined } : null;

// Quando testa como jogador, pré-semeia um quadro Observador (somente leitura) + página de bastidores (sem permissão).
const diariosIniciais = usuario === "jogador" ? [{
  _id: "journaladvdemo01",
  name: "Além do Véu — Quadros",
  ownership: { default: 2 },
  flags: { "alem-do-veu": { isContainer: true } },
  pages: [
    {
      _id: "pageadvpublic001",
      name: "Quadro Observador",
      type: "alem-do-veu.board",
      ownership: { default: 2 },
      system: {
        schemaVersion: 1,
        scope: "group",
        theme: "cork",
        backstage: "JournalEntry.journaladvdemo01.JournalEntryPage.pageadvhidden001",
        nodes: {
          pub1: { kind: "polaroid", x: 10, y: 20, rotation: 0, img: "icons/svg/mystery-man.svg", caption: "Pista Pública", pin: "#b3121b", uuid: null, author: uid.gm, createdAt: 1 }
        },
        links: {}
      }
    },
    {
      _id: "pageadvhidden001",
      name: "Quadro Observador — Bastidores",
      type: "alem-do-veu.board",
      ownership: { default: 0 },
      system: {
        schemaVersion: 1,
        scope: "backstage",
        theme: "cork",
        nodes: {
          sec1: { kind: "polaroid", x: 200, y: 20, rotation: 0, img: "icons/svg/mystery-man.svg", caption: "Segredo do Culto", pin: "#b3121b", uuid: null, author: uid.gm, createdAt: 2 }
        },
        links: {}
      }
    }
  ]
}] : [];

const mundo = {
  userId: uid[usuario],
  release: { generation: 14, build: 364, channel: "stable", suffix: "", time: 0, node_version: 24, download: "", notes: "", maxGeneration: 14, maxStableGeneration: 14 },
  world: pacote({ id: "bancada", title: "bancada", system: sistema, coreVersion: "14.364", compatibility: { minimum: "14", verified: "14.364" }, version: "1.0.0", lastPlayed: "" }, {}),
  system: pacote(manifesto, { pasta: `systems/${sistema}` }),
  modules: [pacote(modulo, { pasta: `modules/${modulo.id}` })],
  model,
  options: { language: "pt-BR", port: 30000, routePrefix: null, updateChannel: "stable", debug: false, demo: null },
  addresses: {}, files: { storages: ["public", "data"], s3: null }, paused: false, isAdmin: false, demoMode: false,
  systemUpdate: null, coreUpdate: {}, activeUsers: [uid[usuario]], packageWarnings: {}, serverTime: 0, documentTypes: {},
  settings: [],
  users: Object.entries(TIPOS).map(([n, role]) => ({ _id: uid[n], name: n, role, color: "#cc2929", character: null, pronouns: "", hotbar: {}, permissions: {}, flags: {} })),
  actors: primeiroAtor ? [primeiroAtor] : [], items: [], messages: [], journal: diariosIniciais, folders: [], macros: [], tables: [], playlists: [], combats: [], cards: [], packs: [], fog: [],
  scenes: [{
    _id: "cenacenacenacena", name: "Cena dos Ermos", active: true, navigation: true,
    width: 2400, height: 1600, padding: 0, environment: { darknessLevel: 0 },
    grid: { type: 1, size: 100 }, levels: [{ _id: "defaultLevel0000", name: "Chão" }],
    tokens: [], walls: [], lights: [], regions: [], drawings: [], notes: [], sounds: [], tiles: [],
    ownership: { default: 2 },
    flags: usuario === "jogador" ? {
      "alem-do-veu": {
        projections: {
          projdemo01: {
            boardUuid: "JournalEntry.journaladvdemo01.JournalEntryPage.pageadvpublic001",
            x: 300, y: 200, width: 900, height: 600, opacity: 0.95, viewX: 450, viewY: 300, viewZoom: 1
          }
        }
      }
    } : {}
  }]
};

const corpo = fs.readFileSync(path.join(cache, "templates/views/game.hbs"), "utf8");
const pagina = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>bancada</title><base href="/">
<script>const SIGNED_EULA=true, ROUTE_PREFIX="", MESSAGES=null;
localStorage.setItem("core.noCanvas","true"); window.__erros=[];
addEventListener("error",e=>__erros.push(e.message)); addEventListener("unhandledrejection",e=>__erros.push("promessa: "+(e.reason?.stack??e.reason)));
const sock={ connected:true, id:"x", io:{on(){}}, session:{sessionId:"s",userId:${JSON.stringify(uid[usuario])}},
 on(e,f){ if(e==="session") setTimeout(()=>f({sessionId:"s",userId:${JSON.stringify(uid[usuario])}}),0); return this }, once(e,f){return this.on(e,f)}, off(){return this}, prependAny(){}, offAny(){}, onAny(){}, emitEvent(){}, disconnect(){}, timeout(){return this},
 async emit(e,...a){ const cb=typeof a.at(-1)==="function"?a.pop():null; if(!cb) return this;
  if(e==="world") return cb(await (await fetch("/__mundo")).json());
  if(e==="template"){ const r=await fetch("/"+a[0]); return cb(r.ok?{html:await r.text(),success:true}:{error:"404 "+a[0]}); }
  if(e==="time") return cb({serverTime:Date.now(),worldTime:0});
  if(e==="modifyDocument"){ const q=a[0];
   const data=q.operation.data??q.operation.updates??[]; let r=data;
   if(q.action==="create") r=data.map(d=>({...d,_id:d._id??foundry.utils.randomID()}));
   if(q.action==="delete") r=q.operation.ids;
   return cb({...q,userId:${JSON.stringify(uid[usuario])},result:q.action==="get"?[]:r}); }
  cb({}); return this } };
</script>
<link href="css/foundry2.css" rel="stylesheet"><style>@import "fonts/fontawesome/css/all.min.css" layer(variables);</style>
${["jquery.min.js", "handlebars.min.js", "handlebars-intl.min.js", "pixi.min.js", "particle-emitter.min.js", "pixi-graphics-smooth.js", "basis.min.js", "socket.io.min.js", "clipper/clipper.js", "ktx2/basis_transcoder.js", "ktx2/libktx.js", "earcut-edges/earcut-edges.js", "showdown.js", "spark-md5.min.js"].map(s => `<script src="scripts/${s}" defer></script>`).join("\n")}
<script defer src="/__socket.js"></script>
<script src="scripts/vendor.mjs" type="module"></script><script src="scripts/foundry.mjs" type="module"></script>
<style>${(manifesto.styles ?? []).map(s => `@import "systems/${sistema}/${s.src ?? s}" layer(${s.layer ?? "system"});`).join("\n")}
${modulo.styles.map(s => `@import "modules/${modulo.id}/${s}" layer(modules);`).join("\n")}</style>
${(manifesto.scripts ?? []).map(s => `<script defer src="systems/${sistema}/${s}"></script>`).join("")}
${(manifesto.esmodules ?? []).map(s => `<script type="module" src="systems/${sistema}/${s}"></script>`).join("")}
${modulo.esmodules.map(s => `<script type="module" src="modules/${modulo.id}/${s}"></script>`).join("")}
</head><body class="vtt game system-${sistema} theme-dark">${corpo}<aside id="tooltip" role="tooltip" popover="manual"></aside></body></html>`;

const srv = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const manda = (c, tipo, status = 200) => { res.writeHead(status, { "content-type": tipo, "cache-control": "no-store" }); res.end(c); };
  if (url === "/game") return manda(pagina, "text/html; charset=utf-8");
  if (url === "/__mundo") return manda(JSON.stringify(mundo), "application/json");
  if (url === "/__socket.js") return manda("window.io = { connect: () => sock };", "text/javascript");
  const ext = path.extname(url);
  if (url.startsWith(`/modules/${modulo.id}/`)) {
    const f = path.join(MODULO, url.slice(`/modules/${modulo.id}/`.length));
    return fs.existsSync(f) ? manda(fs.readFileSync(f), MIME[ext] ?? "application/octet-stream") : manda("", "text/plain", 404);
  }
  const f = path.join(cache, url.replace(/[:*?"<>|]/g, "_"));
  if (!f.startsWith(path.resolve(cache))) return manda("", "text/plain", 403);
  if (!fs.existsSync(f)) {
    if (process.env.VERBOSO) console.error("404:", url);
    return manda("", "text/plain", 404);
  }
  manda(fs.readFileSync(f), MIME[ext] ?? "application/octet-stream");
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));

const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "adv-edge-"));
const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", [
  "--headless=new", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader",
  "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${perfil}`, "about:blank"
], { stdio: ["ignore", "ignore", "pipe"] });
const porta = await new Promise((ok, erro) => {
  let b = "";
  edge.stderr.on("data", d => { b += d; const m = b.match(/ws:\/\/127\.0\.0\.1:(\d+)/); if (m) ok(m[1]); });
  setTimeout(() => erro(new Error("Edge não abriu")), 20000);
});
const alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find(t => t.type === "page");
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let n = 0;
const espera = new Map(), avisos = [];
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.id) { espera.get(m.id)?.(m.result ?? m); espera.delete(m.id); }
  else if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
    avisos.push(`${m.params.type}: ` + m.params.args.map(a => a.description ?? a.value ?? "").join(" ").slice(0, 500));
  } else if (m.method === "Runtime.exceptionThrown") {
    avisos.push("exceção: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 500));
  }
});
const cdp = (method, params = {}) => new Promise(r => { const id = ++n; espera.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const rodar = async (fn, ...args) => {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};
const dormir = ms => new Promise(r => setTimeout(r, ms));
await cdp("Page.enable"); await cdp("Runtime.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}/game` });

const fim = async codigo => {
  ws.close(); edge.kill(); srv.close();
  setTimeout(() => { try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {} process.exit(codigo); }, 500);
};

let pronto = false;
for (let i = 0; i < 40 && !pronto; i++) {
  await dormir(500);
  pronto = await rodar(() => globalThis.game?.ready === true).catch(() => false);
}
if (!pronto) {
  console.log("NÃO FICOU PRONTO", avisos.slice(0, 12), await rodar(() => ({ erros: globalThis.__erros?.slice(0, 8), game: !!globalThis.game, ready: globalThis.game?.ready })).catch(e => e.message));
  await fim(1);
} else {
  console.log(`== ${sistema} ${manifesto.version} (${usuario}): pronto`);
  let falhas = 0;
  const conferir = (nome, ok, detalhe = "") => {
    if (!ok) falhas++;
    console.log(`${ok ? "ok   " : "FALHA"} ${nome}${!ok && detalhe !== "" ? ` -> ${JSON.stringify(detalhe)}` : ""}`);
  };
  await dormir(500);
  const { provar } = await import(pathToFileURL(path.join(MODULO, "tools/provas.mjs")).href);
  await provar({ rodar, dormir, conferir, usuario, sistema }).catch(e => { falhas++; console.log("QUEBROU", e.stack); });
  const erros = [...new Set([...avisos, ...(await rodar(() => __erros).catch(() => []))])].filter(a => /alem-do-veu|adv-|BoardData|BoardApp|BoardSheet/i.test(a));
  if (erros.length) {
    falhas++;
    console.log("ERROS DO MÓDULO:\n" + erros.slice(0, 10).join("\n"));
  }
  console.log(falhas ? `${falhas} falha(s)` : "Tudo certo.");
  await fim(falhas ? 1 : 0);
}
