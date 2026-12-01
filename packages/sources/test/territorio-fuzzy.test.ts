import { describe, expect, it } from "vitest";

import {
  damerauLevenshtein,
  fuzzySearchCommunes,
  getCommuneByCut,
  getCommuneMetadata,
  listRegions,
} from "../src/index.js";

const top = (query: string) => fuzzySearchCommunes(query, { limit: 3 })[0];

describe("damerauLevenshtein", () => {
  it.each([
    ["", "", 0],
    ["abc", "abc", 0],
    ["providencia", "providensia", 1],
    ["valparaiso", "valparayso", 1],
    ["maipu", "mapiu", 1],
    ["temuco", "temuko", 1],
    ["abc", "", 3],
    ["kitten", "sitting", 3],
  ])("distance(%s, %s) = %i", (left, right, expected) => {
    expect(damerauLevenshtein(left, right)).toBe(expected);
    expect(damerauLevenshtein(right, left)).toBe(expected);
  });

  it("stops early once the distance exceeds the cutoff", () => {
    expect(damerauLevenshtein("aaaaaaaaaa", "bbbbbbbbbb", 2)).toBe(3);
  });
});

describe("fuzzySearchCommunes", () => {
  it.each([
    ["Providensia", "Providencia", "fuzzy"],
    ["Valparayso", "Valparaíso", "fuzzy"],
    ["Temuko", "Temuco", "fuzzy"],
    ["Coihaique", "Coyhaique", "alias"],
    ["Coyhaique", "Coyhaique", "exact"],
    ["Chillan", "Chillán", "exact"],
    ["Maipu", "Maipú", "exact"],
    ["Ñuñoa", "Ñuñoa", "exact"],
    ["nunoa", "Ñuñoa", "exact"],
    ["stgo", "Santiago", "alias"],
    ["valpo", "Valparaíso", "alias"],
    ["conce", "Concepción", "alias"],
    ["viña", "Viña del Mar", "alias"],
    ["antofa", "Antofagasta", "alias"],
    ["pto montt", "Puerto Montt", "alias"],
    ["Pto. Varas", "Puerto Varas", "alias"],
    ["rapa nui", "Isla de Pascua", "alias"],
    ["punta arenas", "Punta Arenas", "exact"],
    ["pta arenas", "Punta Arenas", "alias"],
    ["ohiggins", "O'Higgins", "exact"],
    ["la florida", "La Florida", "exact"],
    ["Pto Mont", "Puerto Montt", "prefix"],
    ["PAC", "Pedro Aguirre Cerda", "alias"],
  ])("%s -> %s (%s)", (query, name, matchType) => {
    expect(top(query)).toMatchObject({ commune: { name }, matchType });
  });

  it("ranks exact matches above near misses", () => {
    const matches = fuzzySearchCommunes("la florida", { limit: 5 });

    expect(matches[0]?.score).toBe(1);
    expect(matches.slice(1).every((match) => match.score < 1)).toBe(true);
  });

  it("filters by region", () => {
    const matches = fuzzySearchCommunes("florida", { region: "Biobío" });

    expect(matches.map((match) => match.commune.id)).toEqual(["08104"]);
  });

  it("returns suggestions for prefixes and nothing for gibberish", () => {
    expect(fuzzySearchCommunes("Puerto", { limit: 10 }).map((match) => match.commune.name)).toEqual(
      expect.arrayContaining(["Puerto Montt", "Puerto Octay", "Puerto Varas"]),
    );
    expect(fuzzySearchCommunes("San", { limit: 10 })).toHaveLength(10);
    expect(fuzzySearchCommunes("xyzqwv")).toEqual([]);
    expect(fuzzySearchCommunes("   ")).toEqual([]);
  });

  it("validates options and query length", () => {
    expect(() => fuzzySearchCommunes("x", { limit: 0 })).toThrow(/limit/);
    expect(() => fuzzySearchCommunes("x", { limit: 51 })).toThrow(/limit/);
    expect(() => fuzzySearchCommunes("x", { minScore: 2 })).toThrow(/minScore/);
    expect(() => fuzzySearchCommunes("a".repeat(101))).toThrow(/maximo/);
  });

  it("returns copies that callers cannot use to corrupt the index", () => {
    const first = top("Providencia");

    if (first) {
      first.commune.name = "Hackeada";
    }

    expect(top("Providencia")?.commune.name).toBe("Providencia");
  });
});

describe("commune metadata", () => {
  it("looks up by CUT code, with or without the leading zero", () => {
    expect(getCommuneByCut("13123")?.name).toBe("Providencia");
    expect(getCommuneByCut("5101")?.name).toBe("Valparaíso");
    expect(getCommuneByCut("05101")?.cut).toBe("05101");
    expect(getCommuneByCut("99999")).toBeUndefined();
    expect(getCommuneByCut("13-123")).toBeUndefined();
  });

  it.each([
    ["Providencia", "America/Santiago", false, "CL-RM"],
    ["Punta Arenas", "America/Punta_Arenas", true, "CL-MA"],
    ["Cabo de Hornos", "America/Punta_Arenas", true, "CL-MA"],
    ["Antártica", "America/Punta_Arenas", true, "CL-MA"],
    ["Isla de Pascua", "Pacific/Easter", false, "CL-VS"],
    ["Coyhaique", "America/Santiago", true, "CL-AI"],
    ["Chaitén", "America/Santiago", true, "CL-LL"],
    ["Futaleufú", "America/Santiago", true, "CL-LL"],
    ["Puerto Montt", "America/Santiago", false, "CL-LL"],
  ])("%s: %s, zona extrema %s", (name, timeZone, extreme, iso) => {
    expect(getCommuneMetadata(name)).toMatchObject({
      annualVacationDays: extreme ? 20 : 15,
      isExtremeZoneVacation: extreme,
      name,
      regionIsoCode: iso,
      timeZone,
    });
  });

  it("accepts aliases and typos when they are unambiguous", () => {
    expect(getCommuneMetadata("rapa nui")?.timeZone).toBe("Pacific/Easter");
    expect(getCommuneMetadata("Providensia")?.cut).toBe("13123");
    expect(getCommuneMetadata("San")).toBeUndefined();
  });

  it("covers every commune with a valid CUT, ISO code and time zone", () => {
    const isoCodes = new Set(listRegions().map((region) => region.isoCode));
    let extremeCount = 0;

    for (let cut = 1000; cut < 17000; cut += 1) {
      const metadata = getCommuneByCut(String(cut));

      if (!metadata) {
        continue;
      }

      expect(metadata.cut).toMatch(/^\d{5}$/);
      expect(isoCodes.has(metadata.regionIsoCode)).toBe(true);
      expect(["America/Santiago", "America/Punta_Arenas", "Pacific/Easter"]).toContain(
        metadata.timeZone,
      );
      extremeCount += metadata.isExtremeZoneVacation ? 1 : 0;
    }

    // Aysen (10) + Magallanes (11) + Provincia de Palena (4).
    expect(extremeCount).toBe(25);
  });
});
