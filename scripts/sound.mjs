/**
 * Sons procedurais com Web Audio API (sem arquivos de áudio externos).
 * Respeita o volume global de interface do Foundry e a preferência `enableSounds` do módulo.
 */
import { MODULE_ID } from "./constants.mjs";

let audioCtx = null;

function getContext() {
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try { audioCtx = new Ctor(); } catch { return null; }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getVolume() {
  try {
    if (globalThis.game?.settings) {
      if (!game.settings.get(MODULE_ID, "enableSounds")) return 0;
      const iface = Number(game.settings.get("core", "globalInterfaceVolume"));
      if (Number.isFinite(iface)) return Math.max(0, Math.min(1, iface));
    }
  } catch { /* fora do Foundry (pré-visualização) */ }
  return 0.5;
}

/** Clique seco de alfinete entrando na cortiça (~65 ms). */
export function playPin() {
  const vol = getVolume();
  if (vol <= 0) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // Batida grave curta (cortiça)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(190, now);
  osc.frequency.exponentialRampToValueAtTime(62, now + 0.055);
  gain.gain.setValueAtTime(0.32 * vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.07);

  // Estalo agudo curto (ponta metálica)
  const click = ctx.createOscillator();
  const cGain = ctx.createGain();
  click.type = "sine";
  click.frequency.setValueAtTime(1650, now);
  click.frequency.exponentialRampToValueAtTime(480, now + 0.02);
  cGain.gain.setValueAtTime(0.14 * vol, now);
  cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
  click.connect(cGain).connect(ctx.destination);
  click.start(now);
  click.stop(now + 0.03);
}

/** Estalo suave de fio esticado entre dois alfinetes (~95 ms). */
export function playString() {
  const vol = getVolume();
  if (vol <= 0) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(340, now);
  osc.frequency.exponentialRampToValueAtTime(220, now + 0.09);
  gain.gain.setValueAtTime(0.2 * vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.11);
}

/** Sinal limpo de ping ("olhem aqui", ~260 ms). */
export function playPing() {
  const vol = getVolume();
  if (vol <= 0) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  for (const [freq, amp, dur] of [[660, 0.22, 0.24], [990, 0.1, 0.18]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(amp * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

/** Acorde tenso + batida de alfinete quando o Mestre revela uma pista oculta (~420 ms). */
export function playReveal() {
  const vol = getVolume();
  if (vol <= 0) return;
  const ctx = getContext();
  if (!ctx) return;

  playPin();
  const now = ctx.currentTime;
  // Intervalo menor sombrio (noir/KULT) que decai rápido
  for (const [freq, amp] of [[220, 0.16], [261.63, 0.12], [311.13, 0.1]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(amp * vol, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  }
}
