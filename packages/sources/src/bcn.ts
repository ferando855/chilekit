import { normalizeText, sanitizeOptionalText, sanitizeText, sanitizeUrl } from "@chilekit/core";

import { type FetchJsonOptions, fetchJson, fetchText, SourceRequestError } from "./http.js";

// ---------------------------------------------------------------------------
// Constantes y tipos publicos
// ---------------------------------------------------------------------------

export const BCN_SPARQL_ENDPOINT = "https://datos.bcn.cl/sparql";
export const BCN_API_BASE_URL = "https://www.bcn.cl/leychile/api/v1";
export const LEYCHILE_NAVIGATE_URL = "https://www.bcn.cl/leychile/navegar";
export const MAX_LAW_QUERY_LENGTH = 200;
export const MAX_LAW_SEARCH_LIMIT = 20;
/** El Codigo Civil completo en XML supera los 5 MB por defecto de `fetchJson`. */
export const BCN_MAX_NORM_BYTES = 12 * 1024 * 1024;

const MAX_ID_NORMA = 99_999_999;
const MAX_SPARQL_BINDINGS = 200;
const MAX_SPARQL_TERMS = 6;

export type LawGender = "f" | "m";

/** Norma fundamental verificada contra datos.bcn.cl (leychileCode = idNorma). */
export interface CuratedLaw {
  idNorma: number;
  /** "Ley", "DFL", "DL", "Decreto" o "Codigo". */
  type: string;
  number?: string;
  /** Nombre con que se cita habitualmente: "Codigo del Trabajo". */
  shortName: string;
  /** Genero gramatical de `shortName`, para "del Codigo" / "de la Ley". */
  gender: LawGender;
  title: string;
  organism?: string;
  publicationDate?: string;
  aliases: readonly string[];
}

export type LawReferenceSource = "curated" | "bcn-sparql" | "bcn-api" | "id";

export interface LawReference {
  idNorma: number;
  type?: string;
  number?: string;
  title?: string;
  shortName?: string;
  gender?: LawGender;
  organism?: string;
  publicationDate?: string;
  url: string;
  source: LawReferenceSource;
}

export interface LawArticle {
  /** Numero tal como aparece en la norma: "161 bis", "1°". */
  number: string;
  /** Clave para comparar: "161 bis", "2 transitorio". */
  normalizedNumber: string;
  heading?: string;
  text: string;
  idParte?: string;
  derogado: boolean;
  transitorio: boolean;
  /** Ruta jerarquica: ["Libro I", "Titulo V"]. */
  path: string[];
  url?: string;
}

export interface LawSection {
  type: string;
  name?: string;
  heading?: string;
  idParte?: string;
  depth: number;
  derogado: boolean;
  transitorio: boolean;
}

export type LawStatus = "vigente" | "derogada" | "desconocido";

export interface BcnNorm {
  idNorma: number;
  type?: string;
  number?: string;
  title?: string;
  shortName?: string;
  gender?: LawGender;
  organism?: string;
  promulgationDate?: string;
  publicationDate?: string;
  versionDate?: string;
  status: LawStatus;
  derogado: boolean;
  url: string;
  structure: LawSection[];
  articles: LawArticle[];
  /** true si se alcanzo el tope de articulos o secciones procesadas. */
  truncated: boolean;
}

export class BcnXmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BcnXmlError";
  }
}

// ---------------------------------------------------------------------------
// Catalogo curado (offline). Cada idNorma fue verificado en datos.bcn.cl/sparql.
// ---------------------------------------------------------------------------

export const CURATED_LAWS: readonly CuratedLaw[] = [
  {
    idNorma: 242302,
    type: "Decreto",
    number: "100",
    shortName: "Constitución Política de la República",
    gender: "f",
    title:
      "Fija el texto refundido, coordinado y sistematizado de la Constitución Política de la República de Chile",
    organism: "Ministerio Secretaría General de la Presidencia",
    publicationDate: "2005-09-22",
    aliases: [
      "constitucion",
      "constitucion politica",
      "cpr",
      "carta fundamental",
      "constitucion de chile",
    ],
  },
  {
    idNorma: 207436,
    type: "DFL",
    number: "1",
    shortName: "Código del Trabajo",
    gender: "m",
    title: "Fija el texto refundido, coordinado y sistematizado del Código del Trabajo",
    organism: "Ministerio del Trabajo y Previsión Social",
    publicationDate: "2003-01-16",
    aliases: ["codigo del trabajo", "codigo laboral", "cod trabajo"],
  },
  {
    idNorma: 172986,
    type: "DFL",
    number: "1",
    shortName: "Código Civil",
    gender: "m",
    title: "Fija texto refundido, coordinado y sistematizado del Código Civil",
    organism: "Ministerio de Justicia",
    publicationDate: "2000-05-30",
    aliases: ["codigo civil", "cc", "cod civil"],
  },
  {
    idNorma: 22740,
    type: "Ley",
    number: "1552",
    shortName: "Código de Procedimiento Civil",
    gender: "m",
    title: "Código de Procedimiento Civil",
    organism: "Ministerio de Justicia",
    publicationDate: "1902-08-30",
    aliases: ["codigo de procedimiento civil", "cpc", "procedimiento civil"],
  },
  {
    idNorma: 1984,
    type: "Código",
    shortName: "Código Penal",
    gender: "m",
    title: "Código Penal",
    organism: "Ministerio de Justicia",
    aliases: ["codigo penal", "cp", "cod penal"],
  },
  {
    idNorma: 176595,
    type: "Ley",
    number: "19696",
    shortName: "Código Procesal Penal",
    gender: "m",
    title: "Establece Código Procesal Penal",
    organism: "Ministerio de Justicia",
    publicationDate: "2000-10-12",
    aliases: ["codigo procesal penal", "cpp"],
  },
  {
    idNorma: 1974,
    type: "Código",
    shortName: "Código de Comercio",
    gender: "m",
    title: "Código de Comercio",
    organism: "Ministerio de Justicia",
    aliases: ["codigo de comercio", "ccom", "cod comercio"],
  },
  {
    idNorma: 25563,
    type: "Ley",
    number: "7421",
    shortName: "Código Orgánico de Tribunales",
    gender: "m",
    title: "Aprueba el Código Orgánico de Tribunales",
    organism: "Ministerio de Justicia",
    publicationDate: "1943-07-09",
    aliases: ["codigo organico de tribunales", "cot"],
  },
  {
    idNorma: 6374,
    type: "DL",
    number: "830",
    shortName: "Código Tributario",
    gender: "m",
    title: "Código Tributario",
    organism: "Ministerio de Hacienda",
    publicationDate: "1974-12-31",
    aliases: ["codigo tributario", "cod tributario"],
  },
  {
    idNorma: 6368,
    type: "DL",
    number: "824",
    shortName: "Ley sobre Impuesto a la Renta",
    gender: "f",
    title: "Aprueba texto que indica de la Ley sobre Impuesto a la Renta",
    organism: "Ministerio de Hacienda",
    publicationDate: "1974-12-31",
    aliases: ["ley de la renta", "ley de renta", "impuesto a la renta", "lir"],
  },
  {
    idNorma: 6369,
    type: "DL",
    number: "825",
    shortName: "Ley sobre Impuesto a las Ventas y Servicios",
    gender: "f",
    title: "Ley sobre Impuesto a las Ventas y Servicios",
    organism: "Ministerio de Hacienda",
    publicationDate: "1974-12-31",
    aliases: ["ley del iva", "ley de iva", "iva", "impuesto a las ventas y servicios"],
  },
  {
    idNorma: 210676,
    type: "Ley",
    number: "19880",
    shortName: "Ley de Bases de los Procedimientos Administrativos",
    gender: "f",
    title:
      "Establece bases de los procedimientos administrativos que rigen los actos de los órganos de la Administración del Estado",
    organism: "Ministerio Secretaría General de la Presidencia",
    publicationDate: "2003-05-29",
    aliases: ["procedimiento administrativo", "ley de procedimiento administrativo", "lbpa"],
  },
  {
    idNorma: 61438,
    type: "Ley",
    number: "19496",
    shortName: "Ley de Protección de los Derechos de los Consumidores",
    gender: "f",
    title: "Establece normas sobre protección de los derechos de los consumidores",
    organism: "Ministerio de Economía, Fomento y Reconstrucción",
    publicationDate: "1997-03-07",
    aliases: [
      "ley del consumidor",
      "proteccion al consumidor",
      "proteccion del consumidor",
      "derechos del consumidor",
      "lpdc",
    ],
  },
  {
    idNorma: 141599,
    type: "Ley",
    number: "19628",
    shortName: "Ley sobre Protección de la Vida Privada",
    gender: "f",
    title: "Sobre protección de la vida privada",
    organism: "Ministerio Secretaría General de la Presidencia",
    publicationDate: "1999-08-28",
    aliases: [
      "ley de datos personales",
      "proteccion de datos personales",
      "vida privada",
      "proteccion de la vida privada",
    ],
  },
  {
    idNorma: 1209272,
    type: "Ley",
    number: "21719",
    shortName: "Ley que regula la protección y el tratamiento de los datos personales",
    gender: "f",
    title:
      "Regula la protección y el tratamiento de los datos personales y crea la Agencia de Protección de Datos Personales",
    organism: "Ministerio Secretaría General de la Presidencia",
    publicationDate: "2024-12-13",
    aliases: ["agencia de proteccion de datos", "nueva ley de datos personales"],
  },
  {
    idNorma: 1128420,
    type: "Ley",
    number: "21133",
    shortName: "Ley de cotización de trabajadores a honorarios",
    gender: "f",
    title:
      "Modifica las normas para la incorporación de los trabajadores independientes a los regímenes de protección social",
    organism: "Ministerio del Trabajo y Previsión Social",
    publicationDate: "2019-02-02",
    aliases: ["ley de honorarios", "cotizacion honorarios", "trabajadores independientes"],
  },
  {
    idNorma: 213004,
    type: "Ley",
    number: "19886",
    shortName: "Ley de Compras Públicas",
    gender: "f",
    title: "Ley de bases sobre contratos administrativos de suministro y prestación de servicios",
    organism: "Ministerio de Hacienda",
    publicationDate: "2003-07-30",
    aliases: ["compras publicas", "ley de compras", "chilecompra", "mercado publico"],
  },
  {
    idNorma: 29473,
    type: "Ley",
    number: "18046",
    shortName: "Ley sobre Sociedades Anónimas",
    gender: "f",
    title: "Ley sobre sociedades anónimas",
    organism: "Ministerio de Hacienda",
    publicationDate: "1981-10-22",
    aliases: ["sociedades anonimas", "ley de sociedades anonimas", "lsa"],
  },
  {
    idNorma: 1048718,
    type: "Ley",
    number: "20659",
    shortName: "Ley de Empresas en un Día",
    gender: "f",
    title:
      "Simplifica el régimen de constitución, modificación y disolución de las sociedades comerciales",
    organism: "Ministerio de Economía, Fomento y Turismo",
    publicationDate: "2013-02-08",
    aliases: ["empresa en un dia", "empresas en un dia", "tu empresa en un dia"],
  },
  {
    idNorma: 29438,
    type: "Ley",
    number: "18010",
    shortName: "Ley de Operaciones de Crédito de Dinero",
    gender: "f",
    title:
      "Establece normas para las operaciones de crédito y otras obligaciones de dinero que indica",
    organism: "Ministerio de Hacienda",
    publicationDate: "1981-06-27",
    aliases: ["operaciones de credito", "credito de dinero", "interes maximo convencional"],
  },
  {
    idNorma: 1058072,
    type: "Ley",
    number: "20720",
    shortName: "Ley de Reorganización y Liquidación de Empresas y Personas",
    gender: "f",
    title:
      "Sustituye el régimen concursal vigente por una ley de reorganización y liquidación de empresas y personas, y perfecciona el rol de la Superintendencia del ramo",
    organism: "Ministerio de Economía, Fomento y Turismo",
    publicationDate: "2014-01-09",
    aliases: [
      "ley de insolvencia",
      "insolvencia",
      "ley de quiebras",
      "reorganizacion y liquidacion",
    ],
  },
  {
    idNorma: 233421,
    type: "Ley",
    number: "19983",
    shortName: "Ley de Factura",
    gender: "f",
    title: "Regula la transferencia y otorga mérito ejecutivo a copia de la factura",
    organism: "Ministerio de Hacienda",
    publicationDate: "2004-12-15",
    aliases: ["ley de factura", "merito ejecutivo factura", "cesion de facturas"],
  },
  {
    idNorma: 1127890,
    type: "Ley",
    number: "21131",
    shortName: "Ley de Pago a 30 Días",
    gender: "f",
    title: "Establece pago a treinta días",
    organism: "Ministerio de Economía, Fomento y Turismo",
    publicationDate: "2019-01-16",
    aliases: ["pago a 30 dias", "pago a treinta dias"],
  },
  {
    idNorma: 28919,
    type: "Ley",
    number: "17322",
    shortName: "Ley de Cobranza Judicial de Cotizaciones",
    gender: "f",
    title:
      "Normas para la cobranza judicial de cotizaciones, aportes y multas de las instituciones de seguridad social",
    organism: "Ministerio del Trabajo y Previsión Social",
    publicationDate: "1970-08-19",
    aliases: ["cobranza de cotizaciones", "cobranza previsional"],
  },
];

// ---------------------------------------------------------------------------
// Resolucion local de referencias
// ---------------------------------------------------------------------------

type ParsedLawQuery =
  | { kind: "id"; idNorma: number }
  | { kind: "number"; type?: LawTypeKey; number: string }
  | { kind: "text" };

type LawTypeKey = "ley" | "dfl" | "dl" | "decreto";

const TYPE_LABELS: Record<LawTypeKey, string> = {
  decreto: "Decreto",
  dfl: "DFL",
  dl: "DL",
  ley: "Ley",
};

// Segmento del URI de datos.bcn.cl -> etiqueta. Cualquier otro tipo queda sin etiqueta.
const URI_TYPE_LABELS: Record<string, string> = {
  cod: "Código",
  dfl: "DFL",
  dl: "DL",
  dto: "Decreto",
  ley: "Ley",
};

function toKey(value: string): string {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function assertLawQuery(query: string): string {
  if (typeof query !== "string") {
    throw new Error("La consulta debe ser texto.");
  }

  const trimmed = query.trim();

  if (!trimmed || trimmed.length > MAX_LAW_QUERY_LENGTH) {
    throw new Error(`La consulta debe tener entre 1 y ${MAX_LAW_QUERY_LENGTH} caracteres.`);
  }

  return trimmed;
}

/**
 * Interpreta "Ley 19.628", "ley N° 19628", "DFL 1", "D.L. 824", "idNorma 207436" o
 * un numero suelto. Un numero de 6+ digitos se toma como idNorma (no hay leyes con
 * ese numero); uno menor, como numero de ley.
 */
export function parseLawQuery(query: string): ParsedLawQuery {
  const normalized = normalizeText(query.slice(0, MAX_LAW_QUERY_LENGTH))
    .replace(/[°º]/g, " ")
    .replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1");
  const key = normalized
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\bd f l\b/g, "dfl")
    .replace(/\bd l\b/g, "dl")
    .replace(/\bdecreto con fuerza de ley\b/g, "dfl")
    .replace(/\bdecreto ley\b/g, "dl")
    .replace(/\b(?:decreto supremo|ds|dto)\b/g, "decreto");

  const idMatch = /^(?:id ?norma|id)\s?(\d{1,9})$/.exec(key);

  if (idMatch?.[1]) {
    return { idNorma: Number(idMatch[1]), kind: "id" };
  }

  const typed = /^(ley|dfl|dl|decreto)(?: (?:n|no|nro|numero))? (\d{1,6})$/.exec(key);

  if (typed?.[1] && typed[2]) {
    return { kind: "number", number: String(Number(typed[2])), type: typed[1] as LawTypeKey };
  }

  if (/^\d{1,9}$/.test(key)) {
    return key.length >= 6
      ? { idNorma: Number(key), kind: "id" }
      : { kind: "number", number: String(Number(key)) };
  }

  return { kind: "text" };
}

/** Busca una norma del catalogo curado por alias o nombre: "codigo del trabajo", "LIR". */
export function resolveLawAlias(query: string): CuratedLaw | undefined {
  const key = toKey(query.slice(0, MAX_LAW_QUERY_LENGTH)).replace(/^(?:el|la|los|las) /, "");

  if (!key) {
    return undefined;
  }

  return CURATED_LAWS.find(
    (law) => toKey(law.shortName) === key || law.aliases.some((alias) => toKey(alias) === key),
  );
}

/**
 * Resolucion local e instantanea (sin red) de una referencia a una norma: alias del
 * catalogo, numero de ley conocido o idNorma explicito.
 */
export function resolveLawReference(query: string): LawReference | undefined {
  const trimmed = assertLawQuery(query);
  const alias = resolveLawAlias(trimmed);

  if (alias) {
    return curatedToReference(alias);
  }

  const parsed = parseLawQuery(trimmed);

  if (parsed.kind === "id") {
    if (!isValidIdNorma(parsed.idNorma)) {
      return undefined;
    }

    const curated = CURATED_LAWS.find((law) => law.idNorma === parsed.idNorma);

    return curated
      ? curatedToReference(curated)
      : { idNorma: parsed.idNorma, source: "id", url: lawUrl(parsed.idNorma) };
  }

  if (parsed.kind === "number") {
    const label = parsed.type ? TYPE_LABELS[parsed.type] : "Ley";
    const matches = CURATED_LAWS.filter(
      (law) => law.number === parsed.number && law.type === label,
    );

    // "DFL 1" es tanto el Codigo del Trabajo como el Codigo Civil: no se adivina.
    return matches.length === 1 && matches[0] ? curatedToReference(matches[0]) : undefined;
  }

  return undefined;
}

function curatedToReference(law: CuratedLaw): LawReference {
  return {
    gender: law.gender,
    idNorma: law.idNorma,
    number: law.number,
    organism: law.organism,
    publicationDate: law.publicationDate,
    shortName: law.shortName,
    source: "curated",
    title: law.title,
    type: law.type,
    url: lawUrl(law.idNorma),
  };
}

function isValidIdNorma(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= MAX_ID_NORMA;
}

/** URL oficial de LeyChile para una norma (y opcionalmente una parte/articulo). */
export function lawUrl(idNorma: number, idParte?: string): string {
  if (!isValidIdNorma(idNorma)) {
    throw new Error(`idNorma invalido: ${String(idNorma).slice(0, 20)}`);
  }

  const url = new URL(LEYCHILE_NAVIGATE_URL);
  url.searchParams.set("idNorma", String(idNorma));

  if (idParte && /^\d{1,12}$/.test(idParte)) {
    url.searchParams.set("idParte", idParte);
  }

  return sanitizeUrl(url.toString()) ?? LEYCHILE_NAVIGATE_URL;
}

function searchCurated(query: string): CuratedLaw[] {
  const exact = resolveLawAlias(query);
  const parsed = parseLawQuery(query);
  const tokens = toKey(query)
    .split(" ")
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
  const results: CuratedLaw[] = exact ? [exact] : [];

  for (const law of CURATED_LAWS) {
    if (results.includes(law)) {
      continue;
    }

    if (parsed.kind === "number" && law.number === parsed.number) {
      if (!parsed.type || TYPE_LABELS[parsed.type] === law.type) {
        results.push(law);
      }
      continue;
    }

    if (parsed.kind === "id" && law.idNorma === parsed.idNorma) {
      results.push(law);
      continue;
    }

    if (tokens.length === 0) {
      continue;
    }

    const haystack = toKey([law.shortName, law.title, ...law.aliases].join(" "));

    if (tokens.every((token) => haystack.includes(token))) {
      results.push(law);
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Busqueda remota (datos.bcn.cl/sparql) con terminos en lista blanca
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "a",
  "al",
  "con",
  "de",
  "del",
  "el",
  "en",
  "la",
  "las",
  "lo",
  "los",
  "o",
  "para",
  "por",
  "que",
  "se",
  "sin",
  "sobre",
  "su",
  "un",
  "una",
  "y",
]);

/**
 * Terminos de busqueda seguros para SPARQL: solo letras y digitos Unicode (sin
 * comillas, llaves, barras ni controles), 3 a 40 caracteres, maximo 6. Se usa una
 * lista blanca en vez de escapar: ningun caracter con significado en SPARQL o en la
 * sintaxis de texto de Virtuoso puede llegar a la consulta.
 */
export function toSparqlSearchTerms(query: string): string[] {
  const terms: string[] = [];

  for (const raw of query
    .slice(0, MAX_LAW_QUERY_LENGTH)
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || raw.length > 40 || STOPWORDS.has(raw) || terms.includes(raw)) {
      continue;
    }

    if (!/^[\p{L}\p{N}]+$/u.test(raw)) {
      continue;
    }

    terms.push(raw);

    if (terms.length >= MAX_SPARQL_TERMS) {
      break;
    }
  }

  return terms;
}

/**
 * Construye la consulta SPARQL de busqueda de normas. Devuelve undefined si la
 * consulta no deja terminos utilizables.
 */
export function buildLawSearchSparql(query: string, limit = 10): string | undefined {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 1, 1), MAX_LAW_SEARCH_LIMIT) * 3;
  const parsed = parseLawQuery(query);
  const head = [
    "PREFIX n: <http://datos.bcn.cl/ontologies/bcn-norms#>",
    "PREFIX dc: <http://purl.org/dc/elements/1.1/>",
    "PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>",
    "SELECT ?s ?code ?num ?title ?date WHERE {",
  ];
  const optional = [
    "  OPTIONAL { ?s n:hasNumber ?num }",
    "  OPTIONAL { ?s dc:title ?title }",
    "  OPTIONAL { ?s n:publishDate ?date }",
  ];

  if (parsed.kind === "id") {
    if (!isValidIdNorma(parsed.idNorma)) {
      return undefined;
    }

    // idNorma es un entero validado: se interpola como literal numerico.
    return [
      ...head,
      `  VALUES ?code { ${parsed.idNorma} }`,
      "  ?s a n:RootNorm ; n:leychileCode ?code .",
      ...optional,
      `} LIMIT ${safeLimit}`,
    ].join("\n");
  }

  if (parsed.kind === "number") {
    // number solo contiene digitos (validado por parseLawQuery).
    const segment = parsed.type ? URI_SEGMENTS[parsed.type] : "ley";

    return [
      ...head,
      `  VALUES ?num { "${parsed.number}"^^xsd:string }`,
      "  ?s a n:RootNorm ; n:hasNumber ?num ; n:leychileCode ?code .",
      `  FILTER(STRSTARTS(STR(?s), "http://datos.bcn.cl/recurso/cl/${segment}/"))`,
      ...optional.filter((line) => !line.includes("hasNumber")),
      `} LIMIT ${safeLimit}`,
    ].join("\n");
  }

  const terms = toSparqlSearchTerms(query);

  if (terms.length === 0) {
    return undefined;
  }

  // Cada termino con y sin tildes: los titulos antiguos de BCN estan en mayusculas sin tildes.
  const expression = terms
    .map((term) => {
      const plain = normalizeText(term);
      return plain === term ? `\\"${term}\\"` : `(\\"${term}\\" OR \\"${plain}\\")`;
    })
    .join(" AND ");

  return [
    ...head,
    "  ?s a n:RootNorm ; n:leychileCode ?code ; dc:title ?title .",
    "  OPTIONAL { ?s n:hasNumber ?num }",
    "  OPTIONAL { ?s n:publishDate ?date }",
    `  ?title bif:contains "${expression}" .`,
    `} LIMIT ${safeLimit}`,
  ].join("\n");
}

const URI_SEGMENTS: Record<LawTypeKey, string> = {
  decreto: "dto",
  dfl: "dfl",
  dl: "dl",
  ley: "ley",
};

export interface SearchLawsOptions extends FetchJsonOptions {
  limit?: number;
  /** Solo catalogo curado, sin red. */
  offline?: boolean;
}

export interface LawSearchResponse {
  results: LawReference[];
  /** Avisos no fatales, por ejemplo si BCN no respondio y solo hay resultados locales. */
  warnings: string[];
}

/**
 * Busca normas combinando el catalogo curado (instantaneo) con datos.bcn.cl/sparql.
 * Si la fuente remota falla y hay resultados locales, se devuelven con un aviso.
 */
export async function searchLaws(
  query: string,
  options: SearchLawsOptions = {},
): Promise<LawSearchResponse> {
  const trimmed = assertLawQuery(query);
  const limit = options.limit ?? 10;

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LAW_SEARCH_LIMIT) {
    throw new Error(`limit debe ser un entero entre 1 y ${MAX_LAW_SEARCH_LIMIT}.`);
  }

  const results = searchCurated(trimmed).map(curatedToReference);
  const warnings: string[] = [];

  if (options.offline || results.length >= limit) {
    return { results: results.slice(0, limit), warnings };
  }

  const sparql = buildLawSearchSparql(trimmed, limit);

  if (!sparql) {
    return { results: results.slice(0, limit), warnings };
  }

  try {
    for (const remote of await querySparql(sparql, options)) {
      if (!results.some((item) => item.idNorma === remote.idNorma)) {
        results.push(remote);
      }
    }
  } catch (error) {
    if (results.length === 0) {
      throw error;
    }

    warnings.push(
      `Busqueda en datos.bcn.cl no disponible (${error instanceof Error ? sanitizeText(error.message, { maxLength: 200, singleLine: true }) : "error"}); se muestran solo resultados del catalogo local.`,
    );
  }

  return { results: results.slice(0, limit), warnings };
}

interface SparqlBinding {
  [name: string]: { type?: unknown; value?: unknown } | undefined;
}

async function querySparql(sparql: string, options: FetchJsonOptions): Promise<LawReference[]> {
  const url = new URL(BCN_SPARQL_ENDPOINT);
  url.searchParams.set("query", sparql);

  const payload = (await fetchJson(url, {
    ...options,
    headers: { accept: "application/sparql-results+json" },
  })) as { results?: { bindings?: unknown } } | null;
  const bindings = payload?.results?.bindings;

  if (!Array.isArray(bindings)) {
    throw new Error("datos.bcn.cl devolvio un formato SPARQL inesperado");
  }

  const references: LawReference[] = [];

  for (const binding of bindings.slice(0, MAX_SPARQL_BINDINGS) as SparqlBinding[]) {
    const reference = bindingToReference(binding);

    if (reference && !references.some((item) => item.idNorma === reference.idNorma)) {
      references.push(reference);
    }
  }

  return references;
}

function bindingValue(binding: SparqlBinding, name: string): string | undefined {
  const cell = binding?.[name];
  return cell && typeof cell.value === "string" ? cell.value : undefined;
}

function bindingToReference(binding: SparqlBinding): LawReference | undefined {
  if (!binding || typeof binding !== "object") {
    return undefined;
  }

  const code = bindingValue(binding, "code");

  if (!code || !/^\d{1,9}$/.test(code) || !isValidIdNorma(Number(code))) {
    return undefined;
  }

  const idNorma = Number(code);
  const subject = bindingValue(binding, "s")?.slice(0, 300) ?? "";
  const segment = /^http:\/\/datos\.bcn\.cl\/recurso\/cl\/([a-z]{1,10})\//.exec(subject)?.[1];
  const type = segment ? URI_TYPE_LABELS[segment] : undefined;
  const date = bindingValue(binding, "date");
  const number = sanitizeOptionalText(bindingValue(binding, "num"), {
    maxLength: 40,
    singleLine: true,
  });

  return {
    idNorma,
    number: type === "Código" ? undefined : number,
    publicationDate: date && isIsoDate(date) ? date : undefined,
    source: "bcn-sparql",
    title: sanitizeOptionalText(bindingValue(binding, "title"), {
      maxLength: 400,
      singleLine: true,
    }),
    type,
    url: lawUrl(idNorma),
  };
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// ---------------------------------------------------------------------------
// Texto de normas (BCN API v1) y articulos
// ---------------------------------------------------------------------------

export interface GetLawOptions extends FetchJsonOptions {
  /** API key de LeyChile. Por defecto se lee de la variable BCN_API_KEY. */
  apiKey?: string;
  /** Solo catalogo local: nunca contacta la red ni descarga texto. */
  offline?: boolean;
}

export interface LawDocument {
  reference: LawReference;
  /** Norma completa parseada. Solo existe si se descargo el texto oficial. */
  norm?: BcnNorm;
  textAvailable: boolean;
  /** Explica por que no hay texto y como obtenerlo. Nunca se inventa texto legal. */
  notice?: string;
  url: string;
}

export interface LawArticleLookup {
  reference: LawReference;
  requested: string;
  article?: LawArticle;
  citation: string;
  textAvailable: boolean;
  notice?: string;
  url: string;
}

/**
 * Obtiene una norma por idNorma, numero o alias. Con API key (o un `fetchImpl`
 * inyectado) descarga el texto oficial desde la API v1 de LeyChile; sin ella devuelve
 * la metadata, la URL oficial y como configurar BCN_API_KEY.
 */
export async function getLaw(
  idOrQuery: string | number,
  options: GetLawOptions = {},
): Promise<LawDocument> {
  const reference = await resolveForRetrieval(idOrQuery, options);
  const apiKey = resolveApiKey(options.apiKey);

  if (options.offline || (!apiKey && !options.fetchImpl)) {
    return {
      notice: `Texto no descargado: la API de LeyChile requiere una API key. Define BCN_API_KEY o consulta el texto oficial en ${reference.url}`,
      reference,
      textAvailable: false,
      url: reference.url,
    };
  }

  const url = new URL(`${BCN_API_BASE_URL}/servicio/7/`);
  url.searchParams.set("idNorma", String(reference.idNorma));

  let xml: string;

  try {
    xml = await fetchText(url, {
      fetchImpl: options.fetchImpl,
      headers: {
        accept: "application/xml, text/xml;q=0.9",
        ...(apiKey ? { "x-api-key": apiKey } : {}),
      },
      maxBytes: options.maxBytes ?? BCN_MAX_NORM_BYTES,
      timeoutMs: options.timeoutMs,
    });
  } catch (error) {
    if (error instanceof SourceRequestError && (error.status === 401 || error.status === 403)) {
      return {
        notice: `LeyChile rechazo la solicitud (${error.status}): ${apiKey ? "la API key no es valida o no tiene permisos" : "falta BCN_API_KEY"}. Texto oficial: ${reference.url}`,
        reference,
        textAvailable: false,
        url: reference.url,
      };
    }

    throw error;
  }

  const norm = parseBcnNormXml(xml);

  if (norm.idNorma !== reference.idNorma) {
    throw new Error(
      `LeyChile devolvio la norma ${norm.idNorma} en vez de ${reference.idNorma}; se descarta la respuesta.`,
    );
  }

  const enriched: BcnNorm = {
    ...norm,
    gender: reference.gender ?? norm.gender,
    organism: reference.organism ?? norm.organism,
    publicationDate: reference.publicationDate ?? norm.publicationDate,
    shortName: reference.shortName ?? norm.shortName,
  };

  return {
    norm: enriched,
    reference: {
      ...reference,
      number: reference.number ?? norm.number,
      organism: reference.organism ?? norm.organism,
      publicationDate: reference.publicationDate ?? norm.publicationDate,
      title: reference.title ?? norm.title,
      type: reference.type ?? norm.type,
    },
    textAvailable: true,
    url: norm.url,
  };
}

/**
 * Obtiene un articulo especifico ("161", "161 bis", "art. 2° transitorio") con su
 * cita formal. Sin texto oficial disponible entrega la cita y la URL, nunca texto.
 */
export async function getLawArticle(
  idOrQuery: string | number,
  article: string,
  options: GetLawOptions = {},
): Promise<LawArticleLookup> {
  const requested = normalizeArticleNumber(article, { allowLetterSuffix: true });

  if (!requested) {
    throw new Error(
      `Articulo invalido: "${sanitizeText(String(article), { maxLength: 40, singleLine: true })}"`,
    );
  }

  const document = await getLaw(idOrQuery, options);

  if (!document.norm) {
    return {
      citation: formatLegalCitation(document.reference, requested),
      notice: document.notice,
      reference: document.reference,
      requested,
      textAvailable: false,
      url: document.url,
    };
  }

  const found = findLawArticle(document.norm, requested);

  if (!found) {
    throw new Error(
      `El articulo ${requested} no existe en ${describeLaw(document.norm)} (${document.norm.articles.length} articulos).`,
    );
  }

  return {
    article: found,
    citation: formatLegalCitation(document.norm, found),
    reference: document.reference,
    requested,
    textAvailable: true,
    url: found.url ?? document.url,
  };
}

async function resolveForRetrieval(
  idOrQuery: string | number,
  options: GetLawOptions,
): Promise<LawReference> {
  if (typeof idOrQuery === "number") {
    if (!isValidIdNorma(idOrQuery)) {
      throw new Error("idNorma debe ser un entero positivo.");
    }

    return resolveLawReference(`idNorma ${idOrQuery}`) as LawReference;
  }

  const local = resolveLawReference(idOrQuery);

  if (local) {
    return local;
  }

  if (options.offline) {
    throw new Error(
      `Norma no encontrada en el catalogo local: "${sanitizeText(idOrQuery, { maxLength: 80, singleLine: true })}". Usa el idNorma o busca con searchLaws.`,
    );
  }

  const { results } = await searchLaws(idOrQuery, { ...options, limit: 5 });

  if (results.length === 1 && results[0]) {
    return results[0];
  }

  if (results.length === 0) {
    throw new Error(
      `Norma no encontrada: "${sanitizeText(idOrQuery, { maxLength: 80, singleLine: true })}".`,
    );
  }

  throw new Error(
    `Consulta ambigua: ${results
      .map((item) => `${describeLaw(item)} (idNorma ${item.idNorma})`)
      .join("; ")}. Indica el idNorma.`,
  );
}

function resolveApiKey(explicit: string | undefined): string | undefined {
  const value = (explicit ?? process.env.BCN_API_KEY)?.trim();

  if (!value) {
    return undefined;
  }

  if (!/^[\x21-\x7e]{8,512}$/.test(value)) {
    throw new Error("BCN_API_KEY tiene un formato invalido.");
  }

  return value;
}

// ---------------------------------------------------------------------------
// Numeros de articulo, busqueda y citas
// ---------------------------------------------------------------------------

const ORDINAL_SUFFIXES = new Set([
  "bis",
  "ter",
  "quater",
  "quinquies",
  "sexies",
  "septies",
  "octies",
  "novies",
  "nonies",
  "decies",
  "undecies",
  "duodecies",
  "terdecies",
  "quaterdecies",
  "quinquiesdecies",
  "quindecies",
  "sexiesdecies",
]);
const ARTICLE_PREFIXES = new Set([
  "articulo",
  "articulos",
  "art",
  "arts",
  "n",
  "no",
  "nro",
  "numero",
]);
const WORD_NUMBERS = new Set(["unico", "final"]);

export interface NormalizeArticleOptions {
  /** Acepta sufijos de una letra ("152 quater M"). */
  allowLetterSuffix?: boolean;
}

/**
 * Clave canonica de un numero de articulo: "Art. 161°" -> "161", "161-bis" ->
 * "161 bis", "Artículo 2° transitorio" -> "2 transitorio", "152 quáter M" ->
 * "152 quater m". Devuelve undefined si no hay numero reconocible.
 */
export function normalizeArticleNumber(
  value: string,
  options: NormalizeArticleOptions = {},
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const tokens = normalizeText(value.slice(0, 80))
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((token) => {
      const split = /^(\d+)([a-z]+)$/.exec(token);
      return split?.[1] && split[2] ? [split[1], split[2]] : [token];
    });

  let index = 0;

  while (index < tokens.length && ARTICLE_PREFIXES.has(tokens[index] as string)) {
    index += 1;
  }

  const head = tokens[index];

  if (!head) {
    return undefined;
  }

  let number: string;

  if (/^\d{1,5}$/.test(head)) {
    number = String(Number(head));
  } else if (WORD_NUMBERS.has(head)) {
    number = head;
  } else {
    return undefined;
  }

  const parts = [number];

  for (const token of tokens.slice(index + 1)) {
    if (ORDINAL_SUFFIXES.has(token)) {
      parts.push(token);
    } else if (options.allowLetterSuffix && /^[a-z]$/.test(token) && parts.length <= 2) {
      parts.push(token);
    } else if (token === "transitorio" || token === "transitoria") {
      parts.push("transitorio");
      break;
    } else {
      break;
    }
  }

  return parts.join(" ");
}

/** Busca un articulo dentro de una norma parseada. */
export function findLawArticle(norm: BcnNorm, query: string): LawArticle | undefined {
  const key = normalizeArticleNumber(query, { allowLetterSuffix: true });

  if (!key) {
    return undefined;
  }

  return norm.articles.find((article) => article.normalizedNumber === key);
}

export interface LawTextMatch {
  article: LawArticle;
  snippet: string;
}

/** Busca texto (sin tildes ni mayusculas) dentro de los articulos de una norma. */
export function searchLawText(norm: BcnNorm, query: string, limit = 10): LawTextMatch[] {
  const needle = normalizeText(String(query).slice(0, MAX_LAW_QUERY_LENGTH)).replace(/\s+/g, " ");

  if (needle.length < 2) {
    return [];
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("limit debe ser un entero entre 1 y 50.");
  }

  const matches: LawTextMatch[] = [];

  for (const article of norm.articles) {
    // normalizeText preserva el largo salvo por marcas combinantes; se recalcula el
    // indice en el texto plano para que el extracto calce.
    const plain = normalizeText(article.text).replace(/\s+/g, " ");
    const position = plain.indexOf(needle);

    if (position === -1) {
      continue;
    }

    const start = Math.max(0, position - 80);
    const end = Math.min(plain.length, position + needle.length + 80);
    const flat = article.text.replace(/\s+/g, " ");
    const snippet = `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;

    matches.push({ article, snippet });

    if (matches.length >= limit) {
      break;
    }
  }

  return matches;
}

export interface CitationOptions {
  /** "formal" (por defecto) incluye designacion, publicacion y URL; "short" solo el nombre. */
  style?: "formal" | "short";
}

type CitationSource = Pick<
  LawReference,
  "idNorma" | "type" | "number" | "title" | "shortName" | "gender" | "publicationDate" | "organism"
>;

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const TYPE_GENDER: Record<string, LawGender> = {
  Código: "m",
  DFL: "m",
  DL: "m",
  Decreto: "m",
  Ley: "f",
};

/**
 * Cita formal chilena lista para escritos y contratos. Ejemplos:
 * - "Artículo 161 del Código del Trabajo (DFL N° 1, de 2003, del Ministerio del
 *   Trabajo y Previsión Social), publicado en el Diario Oficial el 16 de enero de 2003."
 * - "Ley N° 19.628, sobre protección de la vida privada, publicada en el Diario
 *   Oficial el 28 de agosto de 1999."
 */
export function formatLegalCitation(
  source: CitationSource,
  article?: LawArticle | string,
  options: CitationOptions = {},
): string {
  const formal = options.style !== "short";
  const designation = formatDesignation(source);
  const year = source.publicationDate?.slice(0, 4);
  const shortName = source.shortName
    ? sanitizeText(source.shortName, { maxLength: 200, singleLine: true })
    : undefined;
  let name: string;
  let gender: LawGender;

  if (shortName && designation && source.type === "Ley" && /^ley /i.test(shortName)) {
    // "Ley N° 19.628, sobre Protección de la Vida Privada"
    gender = "f";
    name = formal ? `${designation}, ${shortName.slice(4)}` : designation;
  } else if (shortName) {
    // "Código del Trabajo (DFL N° 1, de 2003, del Ministerio del Trabajo y Previsión Social)"
    gender = source.gender ?? "m";
    const details = designation ? [year ? `${designation}, de ${year}` : designation] : [];

    if (designation && source.organism) {
      details.push(`del ${sanitizeText(source.organism, { maxLength: 200, singleLine: true })}`);
    }

    name = formal && details.length > 0 ? `${shortName} (${details.join(", ")})` : shortName;
  } else if (designation) {
    gender = TYPE_GENDER[source.type ?? ""] ?? "f";
    const title = source.title
      ? sentenceCase(sanitizeText(source.title, { maxLength: 300, singleLine: true }))
      : "";
    name = formal && title ? `${designation}, ${title}` : designation;
  } else {
    gender = "f";
    name = `norma idNorma ${source.idNorma}`;
  }

  const articleLabel =
    typeof article === "string"
      ? normalizeArticleNumber(article, { allowLetterSuffix: true })
      : article?.normalizedNumber;
  let citation = articleLabel
    ? `Artículo ${articleLabel} ${gender === "f" ? "de la" : "del"} ${name}`
    : name;

  if (!formal) {
    return citation;
  }

  const published = source.publicationDate ? formatSpanishDate(source.publicationDate) : undefined;

  if (published) {
    citation += `, ${gender === "f" ? "publicada" : "publicado"} en el Diario Oficial el ${published}`;
  }

  const url = typeof article === "object" && article.url ? article.url : lawUrl(source.idNorma);

  return `${citation}. Texto oficial: ${url}`;
}

function formatDesignation(source: CitationSource): string {
  if (!source.type) {
    return "";
  }

  const type = sanitizeText(source.type, { maxLength: 40, singleLine: true });

  if (!source.number || type === "Código") {
    return source.shortName ? "" : type;
  }

  const number = sanitizeText(source.number, { maxLength: 40, singleLine: true });
  const formatted = /^\d{4,}$/.test(number) ? number.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : number;

  return `${type} N° ${formatted}`;
}

function sentenceCase(title: string): string {
  const letters = title.replace(/[^\p{L}]/gu, "");

  if (!letters || letters !== letters.toUpperCase()) {
    return title.charAt(0).toLowerCase() + title.slice(1);
  }

  return title.toLowerCase();
}

function formatSpanishDate(iso: string): string | undefined {
  if (!isIsoDate(iso)) {
    return undefined;
  }

  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];

  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}

function describeLaw(
  source: Pick<LawReference, "type" | "number" | "shortName" | "title" | "idNorma">,
): string {
  if (source.shortName) {
    return source.shortName;
  }

  const designation = formatDesignation({ ...source, shortName: undefined });

  return designation || source.title || `idNorma ${source.idNorma}`;
}

// ---------------------------------------------------------------------------
// Parser XML seguro
// ---------------------------------------------------------------------------

export interface XmlParseLimits {
  /** Largo maximo del documento en caracteres. */
  maxLength?: number;
  /** Profundidad maxima de anidamiento. */
  maxDepth?: number;
  /** Maximo de elementos. */
  maxNodes?: number;
  /** Maximo de atributos por elemento. */
  maxAttributes?: number;
}

interface XmlElement {
  name: string;
  qualifiedName: string;
  attributes: Map<string, string>;
  children: Array<XmlElement | string>;
}

const DEFAULT_XML_LIMITS: Required<XmlParseLimits> = {
  maxAttributes: 64,
  maxDepth: 64,
  maxLength: 16 * 1024 * 1024,
  maxNodes: 500_000,
};

const MAX_ARTICLES = 10_000;
const MAX_SECTIONS = 5_000;

/**
 * Tokenizador XML minimo y defensivo, en tiempo lineal y sin regex sobre el
 * documento completo:
 * - rechaza `<!DOCTYPE` y `<!ENTITY` (XXE, Billion Laughs);
 * - solo decodifica las 5 entidades predefinidas y referencias numericas validas;
 * - topes de largo, profundidad, nodos y atributos;
 * - cualquier error es un `BcnXmlError`.
 */
function parseXmlDocument(xml: string, limits: Required<XmlParseLimits>): XmlElement {
  if (typeof xml !== "string") {
    throw new BcnXmlError("El XML debe ser texto.");
  }

  if (xml.length > limits.maxLength) {
    throw new BcnXmlError(`El XML excede ${limits.maxLength} caracteres.`);
  }

  const document: XmlElement = {
    attributes: new Map(),
    children: [],
    name: "#document",
    qualifiedName: "#document",
  };
  const stack: XmlElement[] = [document];
  let position = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  let nodes = 0;
  let rootSeen = false;

  const appendText = (text: string, raw: boolean) => {
    const parent = stack[stack.length - 1] as XmlElement;

    if (parent === document) {
      if (text.trim()) {
        throw new BcnXmlError("XML mal formado: texto fuera del elemento raiz.");
      }
      return;
    }

    if (text) {
      parent.children.push(raw ? text : decodeEntities(text));
    }
  };

  while (position < xml.length) {
    const lt = xml.indexOf("<", position);

    if (lt === -1) {
      appendText(xml.slice(position), false);
      break;
    }

    if (lt > position) {
      appendText(xml.slice(position, lt), false);
    }

    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end === -1) throw new BcnXmlError("XML mal formado: comentario sin cerrar.");
      position = end + 3;
      continue;
    }

    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end === -1) throw new BcnXmlError("XML mal formado: CDATA sin cerrar.");
      appendText(xml.slice(lt + 9, end), true);
      position = end + 3;
      continue;
    }

    if (xml.startsWith("<!", lt)) {
      throw new BcnXmlError("XML rechazado: DOCTYPE y ENTITY no estan permitidos.");
    }

    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt + 2);
      if (end === -1) throw new BcnXmlError("XML mal formado: instruccion sin cerrar.");
      position = end + 2;
      continue;
    }

    if (xml.startsWith("</", lt)) {
      const end = xml.indexOf(">", lt + 2);
      if (end === -1) throw new BcnXmlError("XML mal formado: etiqueta de cierre sin '>'.");
      const name = xml.slice(lt + 2, end).trim();
      const current = stack[stack.length - 1] as XmlElement;

      if (current === document || current.qualifiedName !== name) {
        throw new BcnXmlError("XML mal formado: etiquetas no balanceadas.");
      }

      stack.pop();
      position = end + 1;
      continue;
    }

    // Etiqueta de apertura.
    let cursor = lt + 1;
    const nameStart = cursor;

    while (cursor < xml.length && isNameChar(xml.charCodeAt(cursor))) {
      cursor += 1;
    }

    const qualifiedName = xml.slice(nameStart, cursor);

    if (!isValidName(qualifiedName)) {
      throw new BcnXmlError("XML mal formado: nombre de etiqueta invalido.");
    }

    const attributes = new Map<string, string>();
    let selfClosing = false;

    for (;;) {
      while (cursor < xml.length && isWhitespace(xml.charCodeAt(cursor))) {
        cursor += 1;
      }

      if (cursor >= xml.length) {
        throw new BcnXmlError("XML mal formado: etiqueta sin cerrar.");
      }

      if (xml.charCodeAt(cursor) === 0x3e /* > */) {
        cursor += 1;
        break;
      }

      if (xml.startsWith("/>", cursor)) {
        selfClosing = true;
        cursor += 2;
        break;
      }

      const attrStart = cursor;

      while (cursor < xml.length && isNameChar(xml.charCodeAt(cursor))) {
        cursor += 1;
      }

      const attrName = xml.slice(attrStart, cursor);

      if (!isValidName(attrName)) {
        throw new BcnXmlError("XML mal formado: atributo invalido.");
      }

      while (cursor < xml.length && isWhitespace(xml.charCodeAt(cursor))) {
        cursor += 1;
      }

      if (xml.charCodeAt(cursor) !== 0x3d /* = */) {
        throw new BcnXmlError("XML mal formado: atributo sin valor.");
      }

      cursor += 1;

      while (cursor < xml.length && isWhitespace(xml.charCodeAt(cursor))) {
        cursor += 1;
      }

      const quote = xml[cursor];

      if (quote !== '"' && quote !== "'") {
        throw new BcnXmlError("XML mal formado: valor de atributo sin comillas.");
      }

      const valueEnd = xml.indexOf(quote, cursor + 1);

      if (valueEnd === -1) {
        throw new BcnXmlError("XML mal formado: valor de atributo sin cerrar.");
      }

      const rawValue = xml.slice(cursor + 1, valueEnd);

      if (rawValue.includes("<")) {
        throw new BcnXmlError("XML mal formado: '<' dentro de un atributo.");
      }

      if (attributes.has(attrName)) {
        throw new BcnXmlError("XML mal formado: atributo duplicado.");
      }

      if (attributes.size >= limits.maxAttributes) {
        throw new BcnXmlError("XML excede el maximo de atributos por elemento.");
      }

      attributes.set(attrName, decodeEntities(rawValue));
      cursor = valueEnd + 1;
    }

    nodes += 1;

    if (nodes > limits.maxNodes) {
      throw new BcnXmlError(`XML excede ${limits.maxNodes} elementos.`);
    }

    const parent = stack[stack.length - 1] as XmlElement;

    if (parent === document) {
      if (rootSeen) {
        throw new BcnXmlError("XML mal formado: mas de un elemento raiz.");
      }
      rootSeen = true;
    }

    const element: XmlElement = {
      attributes,
      children: [],
      name: localName(qualifiedName),
      qualifiedName,
    };
    parent.children.push(element);

    if (!selfClosing) {
      if (stack.length > limits.maxDepth) {
        throw new BcnXmlError(`XML excede la profundidad maxima (${limits.maxDepth}).`);
      }
      stack.push(element);
    }

    position = cursor;
  }

  if (stack.length !== 1) {
    throw new BcnXmlError("XML mal formado: elementos sin cerrar.");
  }

  const root = document.children.find((child): child is XmlElement => typeof child !== "string");

  if (!root) {
    throw new BcnXmlError("XML vacio: no hay elemento raiz.");
  }

  return root;
}

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNameChar(code: number): boolean {
  return (
    (code >= 0x61 && code <= 0x7a) || // a-z
    (code >= 0x41 && code <= 0x5a) || // A-Z
    (code >= 0x30 && code <= 0x39) || // 0-9
    code === 0x5f || // _
    code === 0x2d || // -
    code === 0x2e || // .
    code === 0x3a || // :
    code >= 0xc0 // letras no ASCII
  );
}

function isValidName(name: string): boolean {
  if (name.length === 0 || name.length > 128) {
    return false;
  }

  const first = name.charCodeAt(0);
  return !(first >= 0x30 && first <= 0x39) && first !== 0x2d && first !== 0x2e;
}

function localName(qualifiedName: string): string {
  const colon = qualifiedName.indexOf(":");
  return (colon === -1 ? qualifiedName : qualifiedName.slice(colon + 1)).toLowerCase();
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
};

/** Decodifica solo entidades predefinidas y numericas; nunca expande entidades declaradas. */
function decodeEntities(text: string): string {
  if (!text.includes("&")) {
    return text;
  }

  let output = "";
  let index = 0;

  for (;;) {
    const amp = text.indexOf("&", index);

    if (amp === -1) {
      return output + text.slice(index);
    }

    output += text.slice(index, amp);
    const semicolon = text.indexOf(";", amp + 1);

    if (semicolon === -1 || semicolon - amp > 10) {
      output += "&";
      index = amp + 1;
      continue;
    }

    const entity = text.slice(amp + 1, semicolon);
    const replacement = decodeEntity(entity);

    if (replacement === undefined) {
      output += "&";
      index = amp + 1;
      continue;
    }

    output += replacement;
    index = semicolon + 1;
  }
}

function decodeEntity(entity: string): string | undefined {
  if (Object.hasOwn(NAMED_ENTITIES, entity)) {
    return NAMED_ENTITIES[entity];
  }

  let code: number | undefined;

  if (/^#x[0-9a-fA-F]{1,6}$/.test(entity)) {
    code = Number.parseInt(entity.slice(2), 16);
  } else if (/^#\d{1,7}$/.test(entity)) {
    code = Number.parseInt(entity.slice(1), 10);
  }

  if (code === undefined) {
    return undefined;
  }

  const allowed =
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff);

  // Un codigo invalido se descarta en vez de producir un caracter peligroso.
  return allowed ? String.fromCodePoint(code) : "";
}

function childElements(element: XmlElement, name?: string): XmlElement[] {
  const result: XmlElement[] = [];

  for (const child of element.children) {
    if (typeof child !== "string" && (!name || child.name === name)) {
      result.push(child);
    }
  }

  return result;
}

function firstChild(element: XmlElement | undefined, name: string): XmlElement | undefined {
  if (!element) {
    return undefined;
  }

  for (const child of element.children) {
    if (typeof child !== "string" && child.name === name) {
      return child;
    }
  }

  return undefined;
}

/** Texto concatenado de un elemento y sus descendientes (la profundidad ya esta acotada). */
function textContent(element: XmlElement | undefined): string {
  if (!element) {
    return "";
  }

  let text = "";

  for (const child of element.children) {
    text += typeof child === "string" ? child : textContent(child);
  }

  return text;
}

function attribute(element: XmlElement | undefined, name: string): string | undefined {
  if (!element) {
    return undefined;
  }

  const target = name.toLowerCase();

  for (const [key, value] of element.attributes) {
    if (localName(key) === target) {
      return value;
    }
  }

  return undefined;
}

const LAW_TYPE_BY_NAME: Record<string, string> = {
  codigo: "Código",
  decreto: "Decreto",
  "decreto con fuerza de ley": "DFL",
  "decreto ley": "DL",
  "decreto supremo": "Decreto",
  dfl: "DFL",
  dl: "DL",
  ds: "Decreto",
  ley: "Ley",
};

/**
 * Parsea el XML de una norma de LeyChile (esquema `Norma` de la API v1 / obtxml) de
 * forma segura. Todo texto sale saneado con `sanitizeText`. Lanza `BcnXmlError` ante
 * XML hostil, mal formado o que no sea una norma.
 */
export function parseBcnNormXml(xml: string, limits: XmlParseLimits = {}): BcnNorm {
  const effective = { ...DEFAULT_XML_LIMITS, ...limits };
  const root = parseXmlDocument(xml, effective);

  if (root.name !== "norma") {
    throw new BcnXmlError("El XML no es una norma de LeyChile (falta el elemento Norma).");
  }

  const idNorma = Number(attribute(root, "normaId") ?? attribute(root, "idNorma"));

  if (!isValidIdNorma(idNorma)) {
    throw new BcnXmlError("La norma no trae un idNorma valido.");
  }

  const identifier = firstChild(root, "identificador");
  const typeNumber = firstChild(firstChild(identifier, "tiposnumeros"), "tiponumero");
  const rawType = cleanInline(
    textContent(firstChild(typeNumber, "abreviacion")) ||
      textContent(firstChild(typeNumber, "tipo")),
    60,
  );
  const type = rawType ? (LAW_TYPE_BY_NAME[toKey(rawType)] ?? rawType) : undefined;
  const number = cleanInline(textContent(firstChild(typeNumber, "numero")), 40);
  const organism = cleanInline(
    textContent(firstChild(firstChild(identifier, "organismos"), "organismo")),
    200,
  );
  const metadata = firstChild(root, "metadatos");
  const title = cleanInline(textContent(firstChild(metadata, "titulonorma")), 1_000);
  const derogado = isFlag(attribute(root, "derogado"), "derogado");
  const hasStatus = attribute(root, "derogado") !== undefined;

  const structure: LawSection[] = [];
  const articles: LawArticle[] = [];
  let truncated = false;

  const visit = (
    container: XmlElement | undefined,
    depth: number,
    path: string[],
    inheritedTransitory: boolean,
  ) => {
    if (!container) {
      return;
    }

    for (const part of childElements(container, "estructurafuncional")) {
      if (articles.length >= MAX_ARTICLES || structure.length >= MAX_SECTIONS) {
        truncated = true;
        return;
      }

      const partType = cleanInline(attribute(part, "tipoParte") ?? "", 60) ?? "";
      const partMeta = firstChild(part, "metadatos");
      const rawText = textContent(firstChild(part, "texto"));
      const idParte = attribute(part, "idParte");
      const safeIdParte = idParte && /^\d{1,12}$/.test(idParte) ? idParte : undefined;
      const partName = cleanInline(textContent(firstChild(partMeta, "nombreparte")), 60);
      const partHeading = cleanInline(textContent(firstChild(partMeta, "tituloparte")), 300);
      const transitorio =
        inheritedTransitory || isFlag(attribute(part, "transitorio"), "transitorio");
      const partDerogado = isFlag(attribute(part, "derogado"), "derogado");
      const nested = firstChild(part, "estructurasfuncionales");

      if (/^art/.test(toKey(partType))) {
        const numberSource = partName ?? rawText.slice(0, 80);
        const baseNumber =
          normalizeArticleNumber(numberSource, { allowLetterSuffix: Boolean(partName) }) ??
          String(articles.length + 1);
        const normalizedNumber =
          transitorio && !baseNumber.endsWith("transitorio")
            ? `${baseNumber} transitorio`
            : baseNumber;

        articles.push({
          derogado: partDerogado,
          heading: partHeading,
          idParte: safeIdParte,
          normalizedNumber,
          number: partName ?? baseNumber,
          path: [...path],
          text: sanitizeText(rawText, { maxLength: 20_000 }),
          transitorio,
          url: safeIdParte ? lawUrl(idNorma, safeIdParte) : undefined,
        });
      } else {
        const heading = partHeading ?? cleanInline(firstLine(rawText), 300);
        const label = cleanInline([partType, partName].filter(Boolean).join(" "), 120) ?? partType;

        structure.push({
          depth,
          derogado: partDerogado,
          heading,
          idParte: safeIdParte,
          name: partName,
          transitorio,
          type: partType || "Sección",
        });

        visit(nested, depth + 1, label ? [...path, label] : path, transitorio);
        continue;
      }

      if (nested) {
        visit(nested, depth + 1, path, transitorio);
      }
    }
  };

  visit(firstChild(root, "estructurasfuncionales"), 0, [], false);

  return {
    articles,
    derogado,
    idNorma,
    number,
    organism,
    promulgationDate: isoAttribute(identifier, "fechaPromulgacion"),
    publicationDate: isoAttribute(identifier, "fechaPublicacion"),
    status: hasStatus ? (derogado ? "derogada" : "vigente") : "desconocido",
    structure,
    title,
    truncated,
    type,
    url: lawUrl(idNorma),
    versionDate: isoAttribute(root, "fechaVersion"),
  };
}

function cleanInline(value: string, maxLength: number): string | undefined {
  return sanitizeOptionalText(value, { maxLength, singleLine: true });
}

function firstLine(text: string): string {
  const trimmed = text.trimStart();
  const newline = trimmed.indexOf("\n");
  return (newline === -1 ? trimmed : trimmed.slice(0, newline)).slice(0, 400);
}

function isFlag(value: string | undefined, flag: string): boolean {
  return value !== undefined && toKey(value) === flag;
}

function isoAttribute(element: XmlElement | undefined, name: string): string | undefined {
  const value = attribute(element, name)?.trim().slice(0, 10);
  return value && isIsoDate(value) ? value : undefined;
}
