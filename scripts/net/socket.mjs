/**
 * Comunicação efêmera em tempo real pelo canal `module.alem-do-veu`.
 * Carrega cursores, ping ("olhem aqui"), indicador de quem está segurando um cartão
 * e o gatilho visual/sonoro de revelação dos bastidores. Nunca grava nada no banco.
 */
import { MODULE_ID } from "../constants.mjs";
import { playPing, playReveal } from "../sound.mjs";

export const SOCKET_CHANNEL = `module.${MODULE_ID}`;
export const CURSOR_THROTTLE_MS = 60;

/**
 * Filtra/valida uma mensagem efêmera recebida pelo socket (função pura, testada no Node).
 * @param {object} msg
 * @param {string} selfUserId
 */
export function normalizeSocketMessage(msg, selfUserId) {
  if (!msg || typeof msg !== "object") return null;
  if (!msg.type || !msg.boardUuid || typeof msg.boardUuid !== "string") return null;
  if (msg.userId && msg.userId === selfUserId) return null;

  switch (msg.type) {
    case "cursor":
      if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return null;
      return { type: "cursor", boardUuid: msg.boardUuid, userId: String(msg.userId ?? ""), x: msg.x, y: msg.y };
    case "cursorLeave":
      return { type: "cursorLeave", boardUuid: msg.boardUuid, userId: String(msg.userId ?? "") };
    case "ping":
      if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return null;
      return {
        type: "ping",
        boardUuid: msg.boardUuid,
        userId: String(msg.userId ?? ""),
        x: msg.x,
        y: msg.y,
        nodeId: typeof msg.nodeId === "string" && msg.nodeId ? msg.nodeId : null
      };
    case "hold":
      return {
        type: "hold",
        boardUuid: msg.boardUuid,
        userId: String(msg.userId ?? ""),
        nodeId: typeof msg.nodeId === "string" && msg.nodeId ? msg.nodeId : null
      };
    case "reveal": {
      const nodeIds = Array.isArray(msg.nodeIds) ? msg.nodeIds.filter(id => typeof id === "string" && id) : [];
      if (!nodeIds.length) return null;
      return { type: "reveal", boardUuid: msg.boardUuid, userId: String(msg.userId ?? ""), nodeIds };
    }
    case "showBoard":
      return {
        type: "showBoard",
        boardUuid: msg.boardUuid,
        userId: String(msg.userId ?? ""),
        focusNodeId: typeof msg.focusNodeId === "string" && msg.focusNodeId ? msg.focusNodeId : null
      };
    default:
      return null;
  }
}

class BoardSocket extends EventTarget {
  constructor() {
    super();
    this._registered = false;
    this._lastCursorAt = 0;
  }

  register() {
    if (this._registered || !globalThis.game?.socket) return;
    this._registered = true;
    game.socket.on(SOCKET_CHANNEL, msg => this.receive(msg));
  }

  /** Processa uma mensagem recebida (também exposto para testes na bancada). */
  receive(rawMsg) {
    const msg = normalizeSocketMessage(rawMsg, game.user?.id ?? "");
    if (!msg) return false;
    const user = msg.userId ? game.users.get(msg.userId) : null;
    const detail = {
      ...msg,
      userName: user?.name ?? "",
      userColor: String(user?.color ?? "#e6b85c")
    };
    this.dispatchEvent(new CustomEvent(msg.type, { detail }));
    return true;
  }

  #emit(payload) {
    if (!globalThis.game?.socket) return;
    game.socket.emit(SOCKET_CHANNEL, { ...payload, userId: game.user.id });
  }

  emitCursor(boardUuid, x, y) {
    const now = performance.now();
    if (now - this._lastCursorAt < CURSOR_THROTTLE_MS) return;
    this._lastCursorAt = now;
    this.#emit({ type: "cursor", boardUuid, x: Math.round(x), y: Math.round(y) });
  }

  emitCursorLeave(boardUuid) {
    this.#emit({ type: "cursorLeave", boardUuid });
  }

  emitPing(boardUuid, x, y, nodeId = null) {
    this.#emit({ type: "ping", boardUuid, x: Math.round(x), y: Math.round(y), nodeId });
  }

  emitHold(boardUuid, nodeId = null) {
    this.#emit({ type: "hold", boardUuid, nodeId });
  }

  emitReveal(boardUuid, nodeIds) {
    if (!Array.isArray(nodeIds) || !nodeIds.length) return;
    this.#emit({ type: "reveal", boardUuid, nodeIds });
    this.dispatchEvent(new CustomEvent("localreveal", { detail: { boardUuid, nodeIds } }));
  }

  /** Mestre pede que todos os clientes conectados abram este quadro (e opcionalmente foquem um cartão público). */
  emitShowBoard(boardUuid, focusNodeId = null) {
    if (!game.user?.isGM || !boardUuid) return;
    this.#emit({ type: "showBoard", boardUuid, focusNodeId: focusNodeId || null });
  }
}

export const boardSocket = new BoardSocket();

/**
 * Conecta um BoardRenderer (da janela ou da projeção na cena) ao canal de presença ao vivo:
 * cursores, ping, indicador de arrasto ("hold") e animação de revelação.
 */
export function bindBoardPresence(renderer, boardUuid, signal) {
  renderer.addEventListener("cursormove", e => {
    boardSocket.emitCursor(boardUuid, e.detail.x, e.detail.y);
  }, { signal });

  renderer.addEventListener("cursorleave", () => {
    boardSocket.emitCursorLeave(boardUuid);
  }, { signal });

  renderer.addEventListener("nodehold", e => {
    boardSocket.emitHold(boardUuid, e.detail.id);
  }, { signal });

  renderer.addEventListener("boardping", e => {
    playPing();
    renderer.showPing({
      x: e.detail.x,
      y: e.detail.y,
      nodeId: e.detail.nodeId,
      color: String(game.user?.color ?? "#e6b85c"),
      name: game.user?.name ?? ""
    });
    boardSocket.emitPing(boardUuid, e.detail.x, e.detail.y, e.detail.nodeId);
  }, { signal });

  boardSocket.addEventListener("cursor", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    renderer.setRemoteCursor(e.detail.userId, {
      name: e.detail.userName,
      color: e.detail.userColor,
      x: e.detail.x,
      y: e.detail.y
    });
  }, { signal });

  boardSocket.addEventListener("cursorLeave", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    renderer.clearRemoteCursor(e.detail.userId);
  }, { signal });

  boardSocket.addEventListener("ping", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    playPing();
    renderer.showPing({
      x: e.detail.x,
      y: e.detail.y,
      nodeId: e.detail.nodeId,
      color: e.detail.userColor,
      name: e.detail.userName
    });
  }, { signal });

  boardSocket.addEventListener("hold", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    renderer.setRemoteHold(e.detail.userId, {
      nodeId: e.detail.nodeId,
      name: e.detail.userName,
      color: e.detail.userColor
    });
  }, { signal });

  boardSocket.addEventListener("reveal", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    playReveal();
    renderer.animateReveal(e.detail.nodeIds);
  }, { signal });

  boardSocket.addEventListener("localreveal", e => {
    if (e.detail.boardUuid !== boardUuid) return;
    renderer.animateReveal(e.detail.nodeIds);
  }, { signal });

  signal?.addEventListener("abort", () => {
    boardSocket.emitCursorLeave(boardUuid);
  });
}
