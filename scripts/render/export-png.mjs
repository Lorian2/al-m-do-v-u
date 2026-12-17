/**
 * Exportação do quadro de investigação em PNG diretamente no navegador (Canvas 2D).
 */
import { cardMetricsOf, DEFAULT_NOTE_COLOR, DEFAULT_PIN, DEFAULT_QUESTION_COLOR, DEFAULT_ZONE_COLOR } from "../constants.mjs";
import { resolveStampVisual } from "../data/board-ops.mjs";
import { pinPoint, stringMidpoint } from "./strings.mjs";
import { nodesBounds } from "./viewport.mjs";

/** Quebra texto em linhas respeitando quebras de linha e um limite aproximado de caracteres (pura, testável no Node). */
export function wrapTextByChars(text, maxChars = 24, maxLines = 8) {
  const paragraphs = String(text ?? "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      if ((current.length + 1 + words[i].length) <= maxChars) {
        current += ` ${words[i]}`;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

/** Nome de arquivo seguro para download. */
export function safePngFilename(name) {
  const slug = String(name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "quadro-investigacao";
  return `${slug}.png`;
}

function loadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const ratio = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / ratio;
  const sh = h / ratio;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines, align = "left") {
  ctx.textAlign = align;
  const paragraphs = String(text ?? "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(""); continue; }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${line} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) line = test;
      else { lines.push(line); line = words[i]; }
    }
    lines.push(line);
  }
  lines.slice(0, maxLines).forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight, maxWidth);
  });
}

function drawPin(ctx, x, y, color) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;
  const grad = ctx.createRadialGradient(x - 2.5, y - 2.5, 1, x, y, 8);
  grad.addColorStop(0, "rgba(255,255,255,0.75)");
  grad.addColorStop(0.38, String(color || DEFAULT_PIN));
  grad.addColorStop(1, "#220507");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Renderiza os dados de um quadro em um elemento `<canvas>` pronto para exportar em PNG.
 * Ignora cartões/fios ocultos (`hidden: true`) por segurança.
 */
export async function renderBoardToCanvas(data, { padding = 72, maxDimension = 3200, includeHidden = false } = {}) {
  const nodesEntries = Object.entries(data?.nodes ?? {}).filter(([, n]) => includeHidden || !n.hidden);
  const zonesEntries = Object.entries(data?.zones ?? {});
  const visibleNodeMap = Object.fromEntries(nodesEntries);
  let bounds = nodesBounds(Object.values(visibleNodeMap));
  for (const [, z] of zonesEntries) {
    if (!bounds) bounds = { x: z.x, y: z.y, width: z.width, height: z.height };
    else {
      const minX = Math.min(bounds.x, z.x);
      const minY = Math.min(bounds.y, z.y);
      const maxX = Math.max(bounds.x + bounds.width, z.x + z.width);
      const maxY = Math.max(bounds.y + bounds.height, z.y + z.height);
      bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
  }
  bounds ??= { x: -420, y: -280, width: 840, height: 560 };

  const worldW = bounds.width + padding * 2;
  const worldH = bounds.height + padding * 2;
  const scale = Math.min(2, maxDimension / Math.max(worldW, worldH, 1));
  const canvasW = Math.max(1, Math.round(worldW * scale));
  const canvasH = Math.max(1, Math.round(worldH * scale));

  const canvasEl = document.createElement("canvas");
  canvasEl.width = canvasW;
  canvasEl.height = canvasH;
  const ctx = canvasEl.getContext("2d");

  const isKult = data?.theme === "kult";
  // Fundo (cortiça noir ou KULT)
  ctx.fillStyle = isKult ? "#151011" : "#5b3e28";
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Granulação sutil determinística
  ctx.fillStyle = isKult ? "rgba(150, 22, 28, 0.14)" : "rgba(30, 17, 8, 0.14)";
  const step = Math.max(14, Math.round(24 * scale));
  for (let gx = 0; gx < canvasW; gx += step) {
    for (let gy = 0; gy < canvasH; gy += step) {
      if (((gx * 7 + gy * 13) % 5) === 0) {
        ctx.fillRect(gx, gy, 2, 2);
      }
    }
  }

  // Vinheta
  const vig = ctx.createRadialGradient(canvasW / 2, canvasH / 2, Math.min(canvasW, canvasH) * 0.25, canvasW / 2, canvasH / 2, Math.max(canvasW, canvasH) * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, isKult ? "rgba(0,0,0,0.78)" : "rgba(0,0,0,0.52)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Pré-carrega imagens das polaroids e recortes
  const loadedImages = new Map();
  await Promise.all(nodesEntries.map(async ([id, n]) => {
    if (n.img) loadedImages.set(id, await loadImage(n.img));
  }));

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-bounds.x + padding, -bounds.y + padding);

  // 0. Zonas de agrupamento no fundo
  for (const [, zone] of zonesEntries) {
    const color = String(zone.color || DEFAULT_ZONE_COLOR);
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(zone.x, zone.y, zone.width, zone.height);
    ctx.setLineDash([]);
    if (zone.label) {
      ctx.font = 'bold 13px "Courier New", monospace';
      const tw = ctx.measureText(zone.label.toUpperCase()).width;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = "rgba(22, 18, 15, 0.92)";
      ctx.fillRect(zone.x + 10, zone.y - 13, tw + 20, 26);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(zone.x + 10, zone.y - 13, tw + 20, 26);
      ctx.fillStyle = "#f4ece0";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(zone.label.toUpperCase(), zone.x + 20, zone.y);
    }
    ctx.restore();
  }

  // 1. Cartões
  for (const [id, node] of nodesEntries) {
    const kind = node.kind || "polaroid";
    const m = cardMetricsOf(kind);
    ctx.save();
    ctx.translate(node.x + m.pin.x, node.y + m.pin.y);
    ctx.rotate((Number(node.rotation ?? 0) * Math.PI) / 180);
    ctx.translate(-m.pin.x, -m.pin.y);

    ctx.shadowColor = "rgba(0,0,0,0.48)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 8;

    if (kind === "polaroid") {
      ctx.fillStyle = isKult ? "#d8cab3" : "#f4efe4";
      ctx.fillRect(0, 0, m.width, m.height);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#1a1816";
      ctx.fillRect(10, 10, 160, 160);
      const img = loadedImages.get(id);
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(10, 10, 160, 160);
        ctx.clip();
        drawCoverImage(ctx, img, 10, 10, 160, 160);
        ctx.restore();
      }
      ctx.fillStyle = isKult ? "#2b1211" : "#241d16";
      ctx.font = '13px "Segoe Script", cursive, sans-serif';
      drawWrappedText(ctx, node.caption || "", m.width / 2, 188, m.width - 20, 15, 2, "center");
    } else if (kind === "note") {
      ctx.fillStyle = String(node.color || DEFAULT_NOTE_COLOR);
      ctx.fillRect(0, 0, m.width, m.height);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#231c14";
      let y = 30;
      if (node.caption) {
        ctx.font = "bold 13px sans-serif";
        drawWrappedText(ctx, node.caption, 12, y, m.width - 24, 16, 2, "left");
        y += 24;
      }
      ctx.font = '13px "Segoe Script", cursive, sans-serif';
      drawWrappedText(ctx, node.body || "", 12, y, m.width - 24, 17, 7, "left");
    } else if (kind === "clipping") {
      ctx.fillStyle = isKult ? "#cfc3ae" : "#e7dec9";
      ctx.fillRect(0, 0, m.width, m.height);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "rgba(40,30,20,0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(1, 1, m.width - 2, m.height - 2);
      ctx.fillStyle = "#1c1814";
      ctx.font = 'bold 14px "Courier New", Georgia, serif';
      drawWrappedText(ctx, (node.caption || "").toUpperCase(), 14, 34, m.width - 28, 16, 2, "left");
      ctx.fillStyle = "rgba(30,24,18,0.45)";
      ctx.fillRect(14, 52, m.width - 28, 1);
      ctx.fillStyle = "#2b241d";
      ctx.font = '12px "Courier New", monospace';
      drawWrappedText(ctx, node.body || "", 14, 70, m.width - 28, 15, 7, "left");
    } else if (kind === "question") {
      const accent = String(node.color || DEFAULT_QUESTION_COLOR);
      ctx.fillStyle = "#1b1615";
      ctx.fillRect(0, 0, m.width, m.height);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(2, 2, m.width - 4, m.height - 4);
      ctx.fillStyle = accent;
      ctx.font = "bold 40px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText("?", m.width / 2, 58);
      ctx.fillStyle = "#f2eae0";
      ctx.font = "bold 14px Georgia, serif";
      drawWrappedText(ctx, node.caption || "?", m.width / 2, 84, m.width - 24, 17, 3, "center");
      if (node.body) {
        ctx.fillStyle = "#c8bdb0";
        ctx.font = "11px sans-serif";
        drawWrappedText(ctx, node.body, m.width / 2, 122, m.width - 24, 14, 2, "center");
      }
    }

    // Carimbo de tinta (se houver)
    const i18n = globalThis.game?.i18n;
    const stamp = resolveStampVisual(node.stamp, (k, fb) => (i18n?.has?.(k) ? i18n.localize(k) : fb));
    if (stamp) {
      ctx.save();
      ctx.translate(m.width / 2, m.height * 0.56);
      ctx.rotate(-0.24);
      ctx.font = 'bold 16px "Courier New", monospace';
      const sw = Math.min(m.width - 14, ctx.measureText(stamp.label).width + 20);
      const sh = 28;
      ctx.globalAlpha = 0.84;
      ctx.fillStyle = "rgba(255, 250, 244, 0.72)";
      ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      ctx.strokeStyle = stamp.color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-sw / 2, -sh / 2, sw, sh);
      ctx.fillStyle = stamp.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(stamp.label, 0, 1, sw - 10);
      ctx.restore();
    }

    ctx.restore();
  }

  // 2. Fios (curva quadrática idêntica a strings.mjs)
  for (const link of Object.values(data?.links ?? {})) {
    if (!includeHidden && link.hidden) continue;
    const nodeA = visibleNodeMap[link.from];
    const nodeB = visibleNodeMap[link.to];
    if (!nodeA || !nodeB || link.from === link.to) continue;
    const a = pinPoint(nodeA);
    const b = pinPoint(nodeB);
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const sag = Math.min(60, dist * 0.08);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2 + sag;
    const style = data.legend?.[link.type] ?? Object.values(data.legend ?? {})[0] ?? { color: "#b3121b", dash: "solid" };

    ctx.save();
    ctx.strokeStyle = String(style.color || "#b3121b");
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(0,0,0,0.48)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 3;
    if (style.dash === "dashed") ctx.setLineDash([12, 8]);
    else if (style.dash === "dotted") ctx.setLineDash([2, 7]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(cx, cy, b.x, b.y);
    ctx.stroke();
    ctx.restore();

    if (link.label) {
      const mid = stringMidpoint(a, b);
      ctx.save();
      ctx.font = "11px sans-serif";
      const tw = ctx.measureText(link.label).width;
      const pw = tw + 16;
      const ph = 20;
      ctx.fillStyle = "rgba(20,16,14,0.9)";
      ctx.strokeStyle = String(style.color || "#b3121b");
      ctx.lineWidth = 1.2;
      ctx.fillRect(mid.x - pw / 2, mid.y - ph / 2, pw, ph);
      ctx.strokeRect(mid.x - pw / 2, mid.y - ph / 2, pw, ph);
      ctx.fillStyle = "#f4ece0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(link.label, mid.x, mid.y);
      ctx.restore();
    }
  }

  // 3. Alfinetes por cima dos fios
  for (const [, node] of nodesEntries) {
    const p = pinPoint(node);
    drawPin(ctx, p.x, p.y, node.pin);
  }

  ctx.restore();
  return canvasEl;
}

/** Gera o PNG e inicia o download no navegador do usuário. */
export async function exportBoardToPng(data, boardName = "alem-do-veu") {
  const canvasEl = await renderBoardToCanvas(data);
  const filename = safePngFilename(boardName);
  const url = await new Promise(resolve => {
    if (canvasEl.toBlob) {
      canvasEl.toBlob(blob => resolve(blob ? URL.createObjectURL(blob) : canvasEl.toDataURL("image/png")), "image/png");
    } else {
      resolve(canvasEl.toDataURL("image/png"));
    }
  });
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { canvas: canvasEl, filename };
}
