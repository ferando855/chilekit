import type { ChileCommune, ChileProvince, ChileRegion } from "@chilekit/core";
import { CHILE_TIME_ZONES, normalizeText } from "@chilekit/core";
import { communes, provinces, regions } from "@clregions/data/array";

const ROMAN_NUMERALS = [
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
  "xvi",
];

export function listRegions(): ChileRegion[] {
  return regions.map((region) => ({ ...region }));
}

export function listCommunesByRegion(regionQuery: string): ChileCommune[] {
  const region = resolveRegion(regionQuery);
  const regionProvinces = provinces.filter((province) => province.regionId === region.id);
  const provinceById = new Map<string, ChileProvince>(
    regionProvinces.map((province) => [province.id, province]),
  );

  return communes
    .filter((commune) => provinceById.has(commune.provinceId))
    .map((commune) => toChileCommune(commune, provinceById.get(commune.provinceId), region))
    .sort((left, right) => left.name.localeCompare(right.name, "es-CL"));
}

/**
 * Busca comunas por nombre. Una coincidencia exacta gana sobre las parciales.
 */
export function searchCommunes(communeQuery: string, limit = 10): ChileCommune[] {
  const query = toMatchKey(communeQuery);

  if (!query) {
    return [];
  }

  const exact = communes.filter((commune) => toMatchKey(commune.name) === query);
  const matches =
    exact.length > 0 ? exact : communes.filter((commune) => matchesWordPrefix(commune.name, query));

  return matches
    .map((commune) => {
      const province = provinces.find((item) => item.id === commune.provinceId);
      const region = province ? regions.find((item) => item.id === province.regionId) : undefined;

      return province && region ? toChileCommune(commune, province, region) : undefined;
    })
    .filter((commune): commune is ChileCommune => Boolean(commune))
    .sort((left, right) => left.name.localeCompare(right.name, "es-CL"))
    .slice(0, limit);
}

/**
 * Devuelve la comuna solo si la consulta es inequivoca.
 */
export function findCommuneInfo(communeQuery: string): ChileCommune | undefined {
  const matches = searchCommunes(communeQuery, 2);

  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Regiones que coinciden con la consulta. Acepta nombre, codigo ("13", "5"),
 * numero romano ("XIV"), abreviacion ("RM") o ISO 3166-2 ("CL-VS").
 */
export function matchRegions(regionQuery: string): ChileRegion[] {
  const query = stripRegionPrefix(toMatchKey(regionQuery));

  if (!query) {
    return [];
  }

  const exact = regions.filter((region) => regionKeys(region).includes(query));

  if (exact.length > 0) {
    return exact.map((region) => ({ ...region }));
  }

  return regions
    .filter((region) =>
      [region.name, region.shortName].some((value) => matchesWordPrefix(value, query)),
    )
    .map((region) => ({ ...region }));
}

export function findRegion(regionQuery: string): ChileRegion | undefined {
  const matches = matchRegions(regionQuery);

  return matches.length === 1 ? matches[0] : undefined;
}

export function resolveRegion(regionQuery: string): ChileRegion {
  const matches = matchRegions(regionQuery);

  if (matches.length === 0) {
    throw new Error(`Region no encontrada: ${regionQuery}`);
  }

  if (matches.length > 1) {
    throw new Error(
      `Region ambigua: "${regionQuery}" coincide con ${matches.map((region) => region.shortName).join(", ")}`,
    );
  }

  return matches[0] as ChileRegion;
}

function regionKeys(region: ChileRegion): string[] {
  const index = Number(region.id);

  return [
    region.id,
    String(index),
    ROMAN_NUMERALS[index - 1] ?? "",
    region.name,
    region.shortName,
    region.abbreviation,
    region.isoCode,
    region.isoCode.replace(/^CL-/i, ""),
  ]
    .map((value) => stripRegionPrefix(toMatchKey(value)))
    .filter(Boolean);
}

function toMatchKey(value: string): string {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripRegionPrefix(value: string): string {
  return value.replace(/^region( de la| del| de)? /, "").trim();
}

/**
 * La consulta debe calzar desde el inicio de una palabra, ignorando espacios:
 * "higgins" y "o higgins" calzan con "O'Higgins", pero "los" no calza con "Carlos".
 */
function matchesWordPrefix(value: string, query: string): boolean {
  const words = toMatchKey(value).split(" ");
  const needle = query.replace(/\s+/g, "");

  return words.some((_, index) => words.slice(index).join("").startsWith(needle));
}

function toChileCommune(
  commune: { id: string; name: string; provinceId: string },
  province: ChileProvince | undefined,
  region: ChileRegion,
): ChileCommune {
  if (!province) {
    throw new Error(`Province not found for commune ${commune.name}`);
  }

  return {
    id: commune.id,
    name: commune.name,
    provinceId: province.id,
    provinceName: province.name,
    regionId: region.id,
    regionName: region.name,
  };
}

// ---------------------------------------------------------------------------
// Busqueda tolerante a errores, alias chilenos y metadata territorial
// ---------------------------------------------------------------------------

export const MAX_COMMUNE_QUERY_LENGTH = 100;
export const MAX_FUZZY_LIMIT = 50;

export type CommuneMatchType = "exact" | "alias" | "prefix" | "fuzzy";

export interface FuzzyCommuneMatch {
  commune: ChileCommune;
  /** 0 a 1; 1 es coincidencia exacta. */
  score: number;
  matchType: CommuneMatchType;
  /** Alias que produjo la coincidencia ("stgo", "valpo"). */
  alias?: string;
}

export interface FuzzySearchOptions {
  /** 1 a 50, por defecto 5. */
  limit?: number;
  /** Puntaje minimo (0 a 1), por defecto 0.6. */
  minScore?: number;
  /** Restringe a una region (acepta lo mismo que `resolveRegion`). */
  region?: string;
}

/**
 * Formas coloquiales o abreviadas de uso real en Chile. Las claves estan normalizadas
 * (minusculas, sin tildes). Cada valor es el codigo CUT de la comuna.
 */
const COMMUNE_ALIASES: Record<string, string> = {
  antofa: "02101",
  "chillan viejo": "16103",
  coihaique: "11101",
  conce: "08101",
  "est central": "13106",
  "estacion central": "13106",
  "hanga roa": "05201",
  "isla robinson crusoe": "05104",
  "la calera": "05502",
  "los angeles": "08301",
  pac: "13121",
  "pta arenas": "12101",
  "pto aysen": "11201",
  "pto montt": "10101",
  "pto natales": "12401",
  "pto varas": "10109",
  "pto williams": "12201",
  "puerto aysen": "11201",
  "puerto natales": "12401",
  "puerto williams": "12201",
  "rapa nui": "05201",
  rapanui: "05201",
  "robinson crusoe": "05104",
  "san bdo": "13401",
  serena: "04101",
  stgo: "13101",
  "stgo centro": "13101",
  "santiago centro": "13101",
  valpo: "05101",
  vina: "05109",
  "vina del mar": "05109",
  barnechea: "13115",
};

// Abreviaturas que se expanden palabra por palabra antes de comparar.
const WORD_ABBREVIATIONS: Record<string, string> = {
  gral: "general",
  pdte: "presidente",
  pta: "punta",
  pto: "puerto",
  sn: "san",
  sta: "santa",
  sto: "santo",
  stgo: "santiago",
};

const MAGALLANES_REGION = "12";
const AYSEN_REGION = "11";
const PALENA_PROVINCE = "104";
const ISLA_DE_PASCUA = "05201";

interface IndexedCommune {
  commune: ChileCommune;
  key: string;
  compact: string;
}

let communeIndex: IndexedCommune[] | undefined;

function getCommuneIndex(): IndexedCommune[] {
  if (!communeIndex) {
    const provinceById = new Map<string, ChileProvince>(
      provinces.map((province) => [province.id, province]),
    );
    const regionById = new Map<string, ChileRegion>(regions.map((region) => [region.id, region]));

    communeIndex = communes.flatMap((commune) => {
      const province = provinceById.get(commune.provinceId);
      const region = province ? regionById.get(province.regionId) : undefined;

      if (!province || !region) {
        return [];
      }

      const key = toMatchKey(commune.name);

      return [
        { commune: toChileCommune(commune, province, region), compact: key.replace(/ /g, ""), key },
      ];
    });
  }

  return communeIndex;
}

function expandAbbreviations(key: string): string {
  return key
    .split(" ")
    .map((word) => WORD_ABBREVIATIONS[word] ?? word)
    .join(" ");
}

/**
 * Busqueda de comunas tolerante a errores de tipeo (Damerau-Levenshtein), tildes,
 * abreviaturas ("pto", "sta") y alias chilenos ("stgo", "valpo", "conce", "rapa nui").
 * Ordena por puntaje; ante empate, alfabetico.
 */
export function fuzzySearchCommunes(
  query: string,
  options: FuzzySearchOptions = {},
): FuzzyCommuneMatch[] {
  const limit = options.limit ?? 5;
  const minScore = options.minScore ?? 0.6;

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_FUZZY_LIMIT) {
    throw new Error(`limit debe ser un entero entre 1 y ${MAX_FUZZY_LIMIT}.`);
  }

  if (!Number.isFinite(minScore) || minScore < 0 || minScore > 1) {
    throw new Error("minScore debe estar entre 0 y 1.");
  }

  if (typeof query !== "string" || query.length > MAX_COMMUNE_QUERY_LENGTH * 4) {
    throw new Error(`La comuna debe tener como maximo ${MAX_COMMUNE_QUERY_LENGTH} caracteres.`);
  }

  const rawKey = toMatchKey(query);

  if (!rawKey) {
    return [];
  }

  if (rawKey.length > MAX_COMMUNE_QUERY_LENGTH) {
    throw new Error(`La comuna debe tener como maximo ${MAX_COMMUNE_QUERY_LENGTH} caracteres.`);
  }

  const regionId = options.region ? resolveRegion(options.region).id : undefined;
  const expanded = expandAbbreviations(rawKey);
  const compactQuery = expanded.replace(/ /g, "");
  const aliasCut = COMMUNE_ALIASES[rawKey] ?? COMMUNE_ALIASES[expanded];
  const best = new Map<string, FuzzyCommuneMatch>();

  const consider = (match: FuzzyCommuneMatch) => {
    if (match.score < minScore) {
      return;
    }

    const previous = best.get(match.commune.id);

    if (!previous || previous.score < match.score) {
      best.set(match.commune.id, match);
    }
  };

  for (const entry of getCommuneIndex()) {
    if (regionId && entry.commune.regionId !== regionId) {
      continue;
    }

    if (entry.key === rawKey || entry.compact === rawKey.replace(/ /g, "")) {
      consider({ commune: { ...entry.commune }, matchType: "exact", score: 1 });
      continue;
    }

    if (entry.key === expanded || entry.compact === compactQuery) {
      consider({ alias: rawKey, commune: { ...entry.commune }, matchType: "alias", score: 0.97 });
      continue;
    }

    if (aliasCut === entry.commune.id) {
      consider({ alias: rawKey, commune: { ...entry.commune }, matchType: "alias", score: 0.95 });
      continue;
    }

    if (matchesWordPrefix(entry.commune.name, expanded)) {
      const ratio = Math.min(1, compactQuery.length / Math.max(entry.compact.length, 1));
      consider({
        commune: { ...entry.commune },
        matchType: "prefix",
        score: round(0.6 + 0.3 * ratio),
      });
      continue;
    }

    // Typos: se compara contra el nombre completo sin espacios. El costo esta acotado
    // por el largo maximo de la consulta (100) y de los nombres (~25).
    const maxDistance = compactQuery.length <= 4 ? 1 : compactQuery.length <= 8 ? 2 : 3;

    if (Math.abs(entry.compact.length - compactQuery.length) > maxDistance) {
      continue;
    }

    const distance = damerauLevenshtein(compactQuery, entry.compact, maxDistance);

    if (distance <= maxDistance) {
      const longest = Math.max(entry.compact.length, compactQuery.length);
      consider({
        commune: { ...entry.commune },
        matchType: "fuzzy",
        score: round(Math.max(0, 0.9 - distance / longest - (distance - 1) * 0.05)),
      });
    }
  }

  return [...best.values()]
    .sort(
      (left, right) =>
        right.score - left.score || left.commune.name.localeCompare(right.commune.name, "es-CL"),
    )
    .slice(0, limit);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Distancia de Damerau-Levenshtein (variante "optimal string alignment") con corte
 * temprano: si toda una fila supera `maxDistance`, devuelve `maxDistance + 1`.
 */
export function damerauLevenshtein(left: string, right: string, maxDistance = Infinity): number {
  if (left === right) {
    return 0;
  }

  const rows = left.length + 1;
  const columns = right.length + 1;
  let previousPrevious = new Array<number>(columns).fill(0);
  let previous = Array.from({ length: columns }, (_, index) => index);
  let current = new Array<number>(columns).fill(0);

  for (let i = 1; i < rows; i += 1) {
    current[0] = i;
    let rowMinimum = current[0];

    for (let j = 1; j < columns; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );

      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, (previousPrevious[j - 2] as number) + 1);
      }

      current[j] = value;
      rowMinimum = Math.min(rowMinimum, value);
    }

    if (rowMinimum > maxDistance) {
      return maxDistance + 1;
    }

    [previousPrevious, previous, current] = [previous, current, previousPrevious];
  }

  return previous[columns - 1] as number;
}

export interface CommuneMetadata extends ChileCommune {
  /** Codigo Unico Territorial (CUT) oficial de 5 digitos. */
  cut: string;
  regionShortName: string;
  /** Codigo ISO 3166-2 de la region ("CL-RM"). */
  regionIsoCode: string;
  /** Huso horario IANA vigente en la comuna. */
  timeZone: string;
  /**
   * Art. 67 inc. 2 del Codigo del Trabajo: en Magallanes, Aysen y la Provincia de
   * Palena el feriado anual es de 20 dias habiles en vez de 15.
   */
  isExtremeZoneVacation: boolean;
  annualVacationDays: 15 | 20;
}

/**
 * Comuna por codigo CUT ("13123"). Acepta 4 digitos cuando la fuente omitio el cero
 * inicial ("5101" -> "05101").
 */
export function getCommuneByCut(cutCode: string): CommuneMetadata | undefined {
  if (typeof cutCode !== "string") {
    return undefined;
  }

  const trimmed = cutCode.trim();

  if (!/^\d{4,5}$/.test(trimmed)) {
    return undefined;
  }

  const cut = trimmed.padStart(5, "0");
  const entry = getCommuneIndex().find((item) => item.commune.id === cut);

  return entry ? toMetadata(entry.commune) : undefined;
}

/**
 * Metadata territorial verificada de una comuna, por CUT o nombre. Solo responde si
 * la consulta es inequivoca (nombre exacto, alias o una unica coincidencia).
 */
export function getCommuneMetadata(communeOrCut: string): CommuneMetadata | undefined {
  if (typeof communeOrCut !== "string" || communeOrCut.length > MAX_COMMUNE_QUERY_LENGTH) {
    return undefined;
  }

  const byCut = getCommuneByCut(communeOrCut);

  if (byCut) {
    return byCut;
  }

  const direct = findCommuneInfo(communeOrCut);

  if (direct) {
    return toMetadata(direct);
  }

  const [first, second] = fuzzySearchCommunes(communeOrCut, { limit: 2, minScore: 0.7 });

  if (
    first &&
    (first.matchType === "exact" ||
      first.matchType === "alias" ||
      !second ||
      first.score - second.score >= 0.1)
  ) {
    return toMetadata(first.commune);
  }

  return undefined;
}

function toMetadata(commune: ChileCommune): CommuneMetadata {
  const region = regions.find((item) => item.id === commune.regionId) as ChileRegion;
  const extremeZone =
    commune.regionId === MAGALLANES_REGION ||
    commune.regionId === AYSEN_REGION ||
    commune.provinceId === PALENA_PROVINCE;
  const zone =
    commune.id === ISLA_DE_PASCUA
      ? "pascua"
      : commune.regionId === MAGALLANES_REGION
        ? "magallanes"
        : "continental";

  return {
    ...commune,
    annualVacationDays: extremeZone ? 20 : 15,
    cut: commune.id,
    isExtremeZoneVacation: extremeZone,
    regionIsoCode: region.isoCode,
    regionShortName: region.shortName,
    timeZone: CHILE_TIME_ZONES[zone].timeZone,
  };
}
