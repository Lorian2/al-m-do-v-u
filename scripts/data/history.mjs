/**
 * Pilha local de Desfazer / Refazer (Undo / Redo) por quadro durante a sessão.
 * Classe pura (sem globais do Foundry, testada no Node) + registro em memória por `boardUuid`.
 */

export class BoardHistory extends EventTarget {
  constructor({ max = 50 } = {}) {
    super();
    this.max = Math.max(1, Number(max) || 50);
    /** @type {Array<{ label: string, undo: () => Promise<void>, redo: () => Promise<void> }>} */
    this._undo = [];
    /** @type {Array<{ label: string, undo: () => Promise<void>, redo: () => Promise<void> }>} */
    this._redo = [];
    this._busy = false;
  }

  get canUndo() { return this._undo.length > 0 && !this._busy; }
  get canRedo() { return this._redo.length > 0 && !this._busy; }
  get undoCount() { return this._undo.length; }
  get redoCount() { return this._redo.length; }
  get isBusy() { return this._busy; }

  #notify() {
    this.dispatchEvent(new CustomEvent("change", {
      detail: { canUndo: this.canUndo, canRedo: this.canRedo }
    }));
  }

  /** Registra uma ação reversível e limpa a pilha de Refazer. */
  push(entry) {
    if (!entry || typeof entry.undo !== "function" || typeof entry.redo !== "function") return;
    this._undo.push({ label: String(entry.label ?? ""), undo: entry.undo, redo: entry.redo });
    if (this._undo.length > this.max) this._undo.shift();
    this._redo.length = 0;
    this.#notify();
  }

  async undo() {
    if (this._busy || !this._undo.length) return { ok: false, label: "" };
    const entry = this._undo.pop();
    this._busy = true;
    this.#notify();
    try {
      await entry.undo();
      this._redo.push(entry);
      return { ok: true, label: entry.label };
    } catch (err) {
      console.warn("alem-do-veu | Falha ao desfazer ação:", err);
      this._undo.push(entry);
      return { ok: false, label: entry.label };
    } finally {
      this._busy = false;
      this.#notify();
    }
  }

  async redo() {
    if (this._busy || !this._redo.length) return { ok: false, label: "" };
    const entry = this._redo.pop();
    this._busy = true;
    this.#notify();
    try {
      await entry.redo();
      this._undo.push(entry);
      return { ok: true, label: entry.label };
    } catch (err) {
      console.warn("alem-do-veu | Falha ao refazer ação:", err);
      this._redo.push(entry);
      return { ok: false, label: entry.label };
    } finally {
      this._busy = false;
      this.#notify();
    }
  }

  clear() {
    this._undo.length = 0;
    this._redo.length = 0;
    this.#notify();
  }
}

/** @type {Map<string, BoardHistory>} */
const histories = new Map();

/** Obtém (ou cria) a pilha de Undo/Redo em memória de um quadro pelo UUID. */
export function historyFor(boardUuid) {
  const key = String(boardUuid ?? "");
  let h = histories.get(key);
  if (!h) {
    h = new BoardHistory();
    histories.set(key, h);
  }
  return h;
}
