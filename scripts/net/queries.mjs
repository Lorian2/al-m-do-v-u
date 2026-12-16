/**
 * Consultas entre clientes via `User#query` (CONFIG.queries) para operações em que
 * o jogador não tem permissão direta de gravação:
 *  - Sugerir uma Polaroid em um quadro onde o jogador é apenas Observador.
 *  - Criar um quadro pessoal quando o jogador não tem permissão de criar diários.
 */
import { BOARD_THEMES, BOARD_TYPE, DEFAULT_PIN, MODULE_ID, NODE_KINDS } from "../constants.mjs";
import { clampRotation, roundCoord } from "../data/board-ops.mjs";
import { addNode } from "../data/board-store.mjs";
import { createBoard } from "../util.mjs";

const { LIMITED, OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;

export const QUERY_SUGGEST = `${MODULE_ID}.suggestPolaroid`;
export const QUERY_CREATE_PERSONAL = `${MODULE_ID}.createPersonalBoard`;

/** Registra os handlers em todos os clientes (chamar no hook `init`). */
export function registerQueries() {
  CONFIG.queries[QUERY_SUGGEST] = handleSuggestPolaroid;
  CONFIG.queries[QUERY_CREATE_PERSONAL] = handleCreatePersonalBoard;
}

function getSender(queryData, queryOptions) {
  const senderId = queryOptions?.userId ?? queryOptions?.user ?? queryData?.userId;
  return senderId ? game.users.get(senderId) ?? null : null;
}

async function handleSuggestPolaroid(queryData, queryOptions = {}) {
  if (!game.user.isGM) throw new Error("GM only");
  const sender = getSender(queryData, queryOptions);
  if (!sender) throw new Error("Invalid sender");

  const board = await fromUuid(queryData?.boardUuid).catch(() => null);
  if (!board || board.type !== BOARD_TYPE) throw new Error("Board not found");
  if (!board.testUserPermission(sender, OBSERVER)) throw new Error("Forbidden");

  const raw = queryData?.card ?? {};
  let safeUuid = null;
  if (typeof raw.uuid === "string" && raw.uuid) {
    const linked = await fromUuid(raw.uuid).catch(() => null);
    if (linked?.testUserPermission?.(sender, LIMITED)) safeUuid = linked.uuid;
  }

  const card = {
    kind: NODE_KINDS.includes(raw.kind) ? raw.kind : "polaroid",
    x: roundCoord(Number(raw.x ?? 0)),
    y: roundCoord(Number(raw.y ?? 0)),
    img: typeof raw.img === "string" && raw.img.trim() ? raw.img.trim() : null,
    caption: String(raw.caption ?? "").trim().slice(0, 240),
    body: String(raw.body ?? "").trim().slice(0, 2000),
    color: typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : null,
    pin: typeof raw.pin === "string" && /^#[0-9a-f]{6}$/i.test(raw.pin) ? raw.pin : DEFAULT_PIN,
    rotation: clampRotation(Number(raw.rotation ?? 0)),
    uuid: safeUuid,
    author: sender.id
  };

  const autoAccept = game.settings.get(MODULE_ID, "autoAcceptSuggestions");
  let accepted = autoAccept;
  if (!autoAccept) {
    const esc = foundry.utils.escapeHTML;
    const captionDisplay = card.caption || game.i18n.localize("ALEM_DO_VEU.NodeEditor.Untitled");
    accepted = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("ALEM_DO_VEU.Query.SuggestTitle"), icon: "fa-solid fa-camera-retro" },
      content: `<p>${game.i18n.format("ALEM_DO_VEU.Query.SuggestPrompt", {
        user: `<strong>${esc(sender.name)}</strong>`,
        caption: `<em>${esc(captionDisplay)}</em>`,
        board: `<strong>${esc(board.name)}</strong>`
      })}</p>`,
      yes: { label: game.i18n.localize("ALEM_DO_VEU.Query.Approve") },
      no: { label: game.i18n.localize("ALEM_DO_VEU.Query.Reject") },
      rejectClose: false
    });
  }

  if (!accepted) return { accepted: false };
  const created = await addNode(board, card);
  if (autoAccept && created) {
    ui.notifications.info(game.i18n.format("ALEM_DO_VEU.Query.AutoAcceptedGM", {
      user: sender.name,
      board: board.name
    }));
  }
  return { accepted: !!created, id: created?.id ?? null };
}

async function handleCreatePersonalBoard(queryData, queryOptions = {}) {
  if (!game.user.isGM) throw new Error("GM only");
  if (!game.settings.get(MODULE_ID, "allowPersonalBoards")) {
    throw new Error("Personal boards disabled");
  }
  const sender = getSender(queryData, queryOptions);
  if (!sender) throw new Error("Invalid sender");

  const name = String(queryData?.name ?? "").trim().slice(0, 80);
  const theme = BOARD_THEMES.includes(queryData?.theme) ? queryData.theme : "cork";
  const page = await createBoard({ name, scope: "personal", theme, ownerId: sender.id });
  return { uuid: page?.uuid ?? null };
}

/* ---------------------------------------- */
/*  Chamadas do lado do cliente             */
/* ---------------------------------------- */

/** Jogador Observador envia uma sugestão de Polaroid ao Mestre ativo. */
export async function requestSuggestPolaroid(page, card) {
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.NoActiveGM", { localize: true });
    return null;
  }
  try {
    const res = await gm.query(
      QUERY_SUGGEST,
      { boardUuid: page.uuid, card, userId: game.user.id },
      { timeout: 30_000 }
    );
    if (res?.accepted) ui.notifications.info("ALEM_DO_VEU.Notify.SuggestionApproved", { localize: true });
    else ui.notifications.info("ALEM_DO_VEU.Notify.SuggestionRejected", { localize: true });
    return res;
  } catch (err) {
    ui.notifications.warn(game.i18n.format("ALEM_DO_VEU.Notify.QueryFailed", { error: err.message }));
    return null;
  }
}

/** Cria um quadro pessoal direto (se o usuário puder) ou pede ao Mestre ativo via query. */
export async function requestCreatePersonalBoard({ name = "", theme = "cork" } = {}) {
  if (!game.user.isGM && !game.settings.get(MODULE_ID, "allowPersonalBoards")) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.PersonalBoardsDisabled", { localize: true });
    return null;
  }
  if (game.user.isGM) {
    return createBoard({ name, scope: "personal", theme, ownerId: game.user.id });
  }
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.NoActiveGM", { localize: true });
    return null;
  }
  try {
    const res = await gm.query(
      QUERY_CREATE_PERSONAL,
      { name, theme, userId: game.user.id },
      { timeout: 15_000 }
    );
    return res?.uuid ? await fromUuid(res.uuid).catch(() => null) : null;
  } catch (err) {
    ui.notifications.warn(game.i18n.format("ALEM_DO_VEU.Notify.QueryFailed", { error: err.message }));
    return null;
  }
}
