/**
 * Adaptador leve e opcional para KULT: Divindade Perdida (sistema `k4lt` 6.x).
 *
 * - Ao arrastar um Ator (`pc`/`npc`): cria Polaroid com retrato, nome e alfinete temático
 *   (latão para PJ, carmesim para PNJ). Nunca vaza Segredos Obscuros em cartões públicos.
 * - Ao arrastar Itens narrativos de investigação (`darksecret`, `dramatichook`, `relationship`,
 *   `disadvantage`): escolhe o tipo de cartão mais natural (Recorte, Hipótese ou Post-it)
 *   já preenchido com o resumo em texto puro.
 * - No `NodeEditor`: exibe metadados do personagem/item vinculado (respeitando permissão de Dono/Mestre
 *   para Segredos Obscuros, Ganchos Dramáticos e Relacionamentos).
 */
import { stripHtml } from "./generic.mjs";

const CONDITION_KEYS = [
  ["conditionAngry", "Angry"],
  ["conditionSad", "Sad"],
  ["conditionScared", "Scared"],
  ["conditionGuiltRidden", "GuiltRidden"],
  ["conditionObsessed", "Obsessed"],
  ["conditionDistracted", "Distracted"],
  ["conditionHaunted", "Haunted"]
];

function i18nOr(key, fallback) {
  const i18n = globalThis.game?.i18n;
  if (i18n?.has?.(key)) return i18n.localize(key);
  return fallback;
}

function capFirst(str) {
  const s = String(str ?? "").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

function listItems(doc) {
  if (!doc?.items) return [];
  return Array.isArray(doc.items) ? doc.items : [...(doc.items.values?.() ?? [])];
}

function canSeePrivate(doc, { user, isGM } = {}) {
  if (isGM) return true;
  if (doc?.isOwner) return true;
  const ownerLevel = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  if (user && typeof doc?.testUserPermission === "function") {
    return doc.testUserPermission(user, ownerLevel);
  }
  return false;
}

function isActorDoc(doc) {
  return doc?.documentName === "Actor" || doc?.type === "pc" || doc?.type === "npc";
}

function isItemDoc(doc) {
  if (doc?.documentName === "Item") return true;
  return [
    "ability", "advantage", "armor", "darksecret", "disadvantage",
    "dramatichook", "family", "gear", "limitation", "move",
    "occupation", "relationship", "weapon"
  ].includes(doc?.type);
}

/** Legenda opcional com sabor de KULT (pode ser escolhida ao criar um quadro novo). */
export const KULT_PRESET_LEGEND = Object.freeze({
  confirmed: { label: "", color: "#b3121b", dash: "solid", sort: 0 },
  suspicion: { label: "", color: "#b3121b", dash: "dashed", sort: 1 },
  contradiction: { label: "", color: "#1f4fa3", dash: "solid", sort: 2 },
  illusion: { label: "", color: "#7a2eb2", dash: "dotted", sort: 3 },
  pact: { label: "", color: "#d49b2a", dash: "dashed", sort: 4 }
});

export const k4ltAdapter = Object.freeze({
  id: "k4lt",
  defaultTheme: "kult",
  presetLegend: KULT_PRESET_LEGEND,

  enrichDocumentCard(doc, baseCard) {
    if (!doc) return baseCard;

    if (isActorDoc(doc)) {
      return {
        ...baseCard,
        kind: "polaroid",
        pin: doc.type === "pc" ? "#d49b2a" : "#b3121b"
      };
    }

    if (isItemDoc(doc)) {
      const sys = doc.system ?? {};
      switch (doc.type) {
        case "darksecret":
          return {
            ...baseCard,
            kind: "clipping",
            body: stripHtml(sys.description, 220),
            pin: "#262224"
          };
        case "dramatichook":
          return {
            ...baseCard,
            kind: "question",
            body: stripHtml(sys.description, 180),
            color: "#b3121b",
            pin: "#b3121b"
          };
        case "relationship":
          return {
            ...baseCard,
            kind: "note",
            body: String(sys.summary ?? "").trim() || stripHtml(sys.description, 160),
            color: "#f0b5b1",
            pin: "#1f4fa3"
          };
        case "disadvantage":
          return {
            ...baseCard,
            kind: "note",
            body: stripHtml(sys.effect || sys.description, 160),
            color: "#e9dec6",
            pin: "#262224"
          };
        case "occupation":
          return {
            ...baseCard,
            kind: "polaroid",
            pin: "#d49b2a"
          };
        default:
          return { ...baseCard, kind: "polaroid" };
      }
    }

    return baseCard;
  },

  getCardMeta(doc, ctx = {}) {
    if (!doc) return [];
    const rows = [];
    const priv = canSeePrivate(doc, ctx);

    if (isActorDoc(doc)) {
      const items = listItems(doc);
      const occ = items.find(i => i.type === "occupation");
      if (occ) {
        const rawArch = occ.system?.customArchetype || occ.system?.archetype || "";
        const arch = rawArch ? i18nOr(`k4lt.archetypes.${rawArch}`, rawArch) : "";
        const val = arch && arch !== occ.name ? `${occ.name} (${arch})` : (occ.name || arch);
        rows.push({
          label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Occupation", "Ocupação"),
          value: val
        });
      }

      const stab = doc.system?.stability;
      if (stab && typeof stab.value === "number") {
        const max = typeof stab.max === "number" ? stab.max : 9;
        rows.push({
          label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Stability", "Estabilidade"),
          value: `${stab.value} / ${max}`
        });
      }

      if (priv) {
        const secrets = items.filter(i => i.type === "darksecret").map(i => i.name).filter(Boolean);
        if (secrets.length) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.DarkSecret", "Segredo Obscuro"),
            value: secrets.join(", ")
          });
        }

        const hooks = items
          .filter(i => i.type === "dramatichook" && !i.system?.completed)
          .map(i => i.name)
          .filter(Boolean);
        if (hooks.length) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.DramaticHook", "Gancho Dramático"),
            value: hooks.slice(0, 3).join(", ")
          });
        }

        const rels = items
          .filter(i => i.type === "relationship")
          .slice(0, 3)
          .map(i => (i.system?.summary ? `${i.name} — ${i.system.summary}` : i.name))
          .filter(Boolean);
        if (rels.length) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Relationships", "Relacionamentos"),
            value: rels.join("; ")
          });
        }

        const activeConds = CONDITION_KEYS
          .filter(([field]) => doc.system?.[field]?.state === "checked")
          .map(([, key]) => i18nOr(`k4lt.conditions.${key}`, key));
        if (activeConds.length) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Conditions", "Condições"),
            value: activeConds.join(", ")
          });
        }
      }
      return rows;
    }

    if (isItemDoc(doc)) {
      const sys = doc.system ?? {};
      const typeLabel = i18nOr(`TYPES.Item.${doc.type}`, doc.type);
      rows.push({
        label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.ItemType", "Tipo"),
        value: typeLabel
      });

      if (doc.type === "occupation") {
        const rawArch = sys.customArchetype || sys.archetype || "";
        if (rawArch) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Archetype", "Arquétipo"),
            value: i18nOr(`k4lt.archetypes.${rawArch}`, rawArch)
          });
        }
      } else if (doc.type === "relationship") {
        if (sys.summary) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Summary", "Resumo"),
            value: String(sys.summary)
          });
        }
        if (Number.isFinite(Number(sys.strength))) {
          rows.push({
            label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Strength", "Vínculo"),
            value: String(sys.strength)
          });
        }
      } else if (doc.type === "dramatichook") {
        rows.push({
          label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Status", "Estado"),
          value: sys.completed
            ? i18nOr("k4lt.ui.DramaticHook.Completed", "Concluído")
            : i18nOr("k4lt.ui.DramaticHook.NotCompleted", "Não concluído")
        });
      } else if (sys.attributemod) {
        const attrKey = capFirst(sys.attributemod);
        const attrLabel = sys.attributemod === "ask"
          ? i18nOr("k4lt.mechanics.Ask", "?")
          : i18nOr(`k4lt.attributes.${attrKey}`, attrKey);
        rows.push({
          label: i18nOr("ALEM_DO_VEU.Adapter.K4lt.Attribute", "Atributo"),
          value: attrLabel
        });
      }
      return rows;
    }

    return rows;
  },

  /** Extrai a teia de itens `relationship` de um Ator k4lt (respeitando permissão de Dono/Mestre). */
  getRelatedDocuments(doc, ctx = {}) {
    if (!doc || !isActorDoc(doc) || !canSeePrivate(doc, ctx)) return [];
    const rels = listItems(doc).filter(i => i.type === "relationship");
    const strengthWord = i18nOr("ALEM_DO_VEU.Adapter.K4lt.Strength", "Vínculo");
    return rels.map(item => {
      const sys = item.system ?? {};
      const summary = String(sys.summary ?? "").trim();
      const hasStrength = sys.strength !== "" && sys.strength != null && Number.isFinite(Number(sys.strength));
      const strengthText = hasStrength ? `${strengthWord} ${Number(sys.strength)}` : "";
      const linkLabel = summary && strengthText
        ? `${summary} (${strengthText})`
        : (summary || strengthText);
      const rawLink = String(sys.link ?? "").trim();
      return {
        name: String(item.name ?? "").trim() || summary,
        targetUuid: rawLink || null,
        fallbackUuid: item.uuid ?? null,
        summary: summary || stripHtml(sys.description, 160),
        linkType: "pact",
        linkLabel,
        img: typeof item.img === "string" && item.img ? item.img : null,
        pin: "#d49b2a"
      };
    }).filter(r => r.name);
  }
});
