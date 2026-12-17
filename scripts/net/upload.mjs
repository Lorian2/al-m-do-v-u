/**
 * Upload automático de imagens coladas da área de transferência (Ctrl+V)
 * ou arrastadas direto do computador do usuário para a pasta do mundo no Foundry.
 */
import { MODULE_ID } from "../constants.mjs";

const MIME_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif"
};

const EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

/** Verifica se um File / Blob é uma imagem suportada pelo Foundry. */
export function isImageFile(file) {
  if (!file) return false;
  if (typeof file.type === "string" && file.type.toLowerCase() in MIME_EXT) return true;
  if (typeof file.name === "string" && EXT_RE.test(file.name)) return true;
  return false;
}

/**
 * Gera um nome de arquivo limpo e único para evitar sobrescrever prints colados (`image.png`).
 * Função pura, testada no Node.
 */
export function buildUploadFilename(file, { now = Date.now(), suffix = null } = {}) {
  const rawName = String(file?.name ?? "").trim();
  const extMatch = rawName.match(EXT_RE);
  const ext = extMatch
    ? extMatch[1].toLowerCase().replace("jpeg", "jpg")
    : (MIME_EXT[String(file?.type ?? "").toLowerCase()] ?? "png");
  const stemRaw = extMatch ? rawName.slice(0, -extMatch[0].length) : rawName;
  const stem = stemRaw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "pista";
  const tag = suffix ?? Math.random().toString(36).slice(2, 6);
  const stamp = new Date(now).toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  return `${stem}-${stamp}-${tag}.${ext}`;
}

/** Extrai arquivos de imagem de um DataTransfer (drop do sistema operacional ou paste Ctrl+V). */
export function extractImageFiles(dataTransfer) {
  if (!dataTransfer) return [];
  const files = [];
  if (dataTransfer.items?.length) {
    for (const item of dataTransfer.items) {
      if (item.kind !== "file") continue;
      const f = item.getAsFile?.();
      if (isImageFile(f)) files.push(f);
    }
  }
  if (!files.length && dataTransfer.files?.length) {
    for (const f of dataTransfer.files) {
      if (isImageFile(f)) files.push(f);
    }
  }
  return files;
}

let ensuredDir = null;

async function ensureUploadDir(dir) {
  if (ensuredDir === dir) return;
  const FP = foundry.applications.apps.FilePicker.implementation;
  const parts = dir.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    try {
      await FP.createDirectory("data", cur);
    } catch {
      // Pasta já existe (comportamento normal)
    }
  }
  ensuredDir = dir;
}

/**
 * Faz upload de uma imagem para `worlds/<worldId>/alem-do-veu` e devolve o caminho salvo.
 * Retorna `null` se o usuário não tiver permissão `FILES_UPLOAD` ou se o upload falhar.
 */
export async function uploadBoardImage(file) {
  if (!isImageFile(file)) return null;
  if (!game.user?.can?.("FILES_UPLOAD")) {
    ui.notifications.warn("ALEM_DO_VEU.Notify.NoUploadPermission", { localize: true });
    return null;
  }

  const worldId = game.world?.id || "default";
  const dir = `worlds/${worldId}/${MODULE_ID}`;
  const filename = buildUploadFilename(file);
  const renamed = new File([file], filename, { type: file.type || "image/png" });

  try {
    await ensureUploadDir(dir);
    const FP = foundry.applications.apps.FilePicker.implementation;
    const res = await FP.upload("data", dir, renamed, {}, { notify: false });
    if (res?.path) return res.path;
  } catch (err) {
    console.warn("alem-do-veu | Falha ao enviar imagem:", err);
  }
  ui.notifications.error("ALEM_DO_VEU.Notify.UploadFailed", { localize: true });
  return null;
}
