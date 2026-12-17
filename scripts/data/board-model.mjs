/**
 * Modelo de dados da página de diário "alem-do-veu.board".
 *
 * Cartões e fios ficam em TypedObjectField indexados por id (não em arrays): assim dois jogadores
 * mexendo ao mesmo tempo gravam chaves diferentes (`system.nodes.<id>.x`) e um não apaga o outro.
 */
import {
  BOARD_SCOPES, BOARD_THEMES, DEFAULT_LEGEND, DEFAULT_PIN, DEFAULT_ZONE_COLOR,
  MIN_ZONE_SIZE, NODE_KINDS, STRING_DASHES
} from "../constants.mjs";

const {
  BooleanField, ColorField, DocumentUUIDField, FilePathField, NumberField,
  SchemaField, StringField, TypedObjectField
} = foundry.data.fields;

const choicesOf = (list, prefix) => Object.fromEntries(list.map(k => [k, `${prefix}.${k}`]));

export class BoardData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["ALEM_DO_VEU.Board"];

  /** Versão do formato dos dados, para migrações futuras. */
  static SCHEMA_VERSION = 1;

  static defineSchema() {
    return {
      schemaVersion: new NumberField({ required: true, integer: true, min: 1, initial: BoardData.SCHEMA_VERSION }),
      scope: new StringField({
        required: true, blank: false, initial: "group",
        choices: choicesOf(BOARD_SCOPES, "ALEM_DO_VEU.Scope")
      }),
      theme: new StringField({
        required: true, blank: false, initial: "cork",
        choices: choicesOf(BOARD_THEMES, "ALEM_DO_VEU.Theme")
      }),
      /** Página de bastidores ligada a este quadro (cartões ocultos, só o Mestre vê). */
      backstage: new DocumentUUIDField({ type: "JournalEntryPage" }),
      legend: new TypedObjectField(new SchemaField({
        label: new StringField({ required: true, blank: true, initial: "" }),
        color: new ColorField({ required: true, nullable: false, initial: "#b3121b" }),
        dash: new StringField({ required: true, blank: false, initial: "solid", choices: STRING_DASHES }),
        sort: new NumberField({ required: true, integer: true, initial: 0 })
      }), { initial: () => foundry.utils.deepClone(DEFAULT_LEGEND) }),
      nodes: new TypedObjectField(new SchemaField({
        kind: new StringField({ required: true, blank: false, initial: "polaroid", choices: NODE_KINDS }),
        x: new NumberField({ required: true, nullable: false, initial: 0 }),
        y: new NumberField({ required: true, nullable: false, initial: 0 }),
        rotation: new NumberField({ required: true, nullable: false, min: -30, max: 30, initial: 0 }),
        img: new FilePathField({ categories: ["IMAGE"] }),
        caption: new StringField({ required: true, blank: true, initial: "" }),
        /** Texto longo de post-its, recortes e notas da hipótese. */
        body: new StringField({ required: true, blank: true, initial: "" }),
        /** Cor do papel (post-it) ou acento (pergunta); null usa o padrão do tipo. */
        color: new ColorField({ required: false, nullable: true, initial: null }),
        /** Documento ligado (ator, item, página, cena...): clique duplo abre. */
        uuid: new DocumentUUIDField(),
        pin: new ColorField({ required: true, nullable: false, initial: DEFAULT_PIN }),
        /** Carimbo visual (chave predefinida como "dead"/"suspect" ou texto livre). */
        stamp: new StringField({ required: true, blank: true, initial: "" }),
        /** Quando travado, o cartão não pode ser arrastado nem apagado por acidente. */
        locked: new BooleanField({ required: true, initial: false }),
        author: new StringField({ required: true, blank: true, initial: "" }),
        createdAt: new NumberField({ required: true, nullable: false, integer: true, initial: 0 })
      })),
      links: new TypedObjectField(new SchemaField({
        from: new StringField({ required: true, blank: false }),
        to: new StringField({ required: true, blank: false }),
        type: new StringField({ required: true, blank: false, initial: "confirmed" }),
        label: new StringField({ required: true, blank: true, initial: "" }),
        author: new StringField({ required: true, blank: true, initial: "" })
      })),
      /** Zonas / áreas de agrupamento no fundo do quadro (ex.: "Suspeitos", "Cena do Crime"). */
      zones: new TypedObjectField(new SchemaField({
        x: new NumberField({ required: true, nullable: false, initial: 0 }),
        y: new NumberField({ required: true, nullable: false, initial: 0 }),
        width: new NumberField({ required: true, nullable: false, min: MIN_ZONE_SIZE.width, initial: 420 }),
        height: new NumberField({ required: true, nullable: false, min: MIN_ZONE_SIZE.height, initial: 300 }),
        label: new StringField({ required: true, blank: true, initial: "" }),
        color: new ColorField({ required: true, nullable: false, initial: DEFAULT_ZONE_COLOR }),
        locked: new BooleanField({ required: true, initial: false }),
        author: new StringField({ required: true, blank: true, initial: "" })
      }))
    };
  }

  /** Fios cujas duas pontas existem neste quadro. */
  get validLinks() {
    return Object.entries(this.links).filter(([, l]) => (l.from in this.nodes) && (l.to in this.nodes) && (l.from !== l.to));
  }

  get nodeCount() {
    return Object.keys(this.nodes).length;
  }

  get linkCount() {
    return this.validLinks.length;
  }
}
