import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildLawSearchSparql,
  CURATED_LAWS,
  findLawArticle,
  formatLegalCitation,
  getLaw,
  getLawArticle,
  getSourceManifest,
  normalizeArticleNumber,
  parseBcnNormXml,
  parseLawQuery,
  resolveLawAlias,
  resolveLawReference,
  searchLaws,
  searchLawText,
} from "../src/index.js";

// Fragmento con la forma del XML de LeyChile (esquema Norma de la API v1).
const CODIGO_TRABAJO_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Norma xmlns="http://www.leychile.cl/esquemas" normaId="207436" fechaVersion="2024-04-26" derogado="no derogado">
  <Identificador fechaPromulgacion="2002-07-31" fechaPublicacion="2003-01-16">
    <TiposNumeros>
      <TipoNumero><Tipo>Decreto con Fuerza de Ley</Tipo><Abreviacion>DFL</Abreviacion><Numero>1</Numero></TipoNumero>
    </TiposNumeros>
    <Organismos><Organismo>MINISTERIO DEL TRABAJO Y PREVISION SOCIAL; SUBSECRETARIA DEL TRABAJO</Organismo></Organismos>
  </Identificador>
  <Metadatos>
    <TituloNorma>FIJA EL TEXTO REFUNDIDO, COORDINADO Y SISTEMATIZADO DEL CODIGO DEL TRABAJO</TituloNorma>
  </Metadatos>
  <EstructurasFuncionales>
    <EstructuraFuncional idParte="8705001" tipoParte="Libro" derogado="no derogado" transitorio="no transitorio">
      <Texto>LIBRO I
DEL CONTRATO INDIVIDUAL DE TRABAJO Y DE LA CAPACITACION LABORAL</Texto>
      <Metadatos><NombreParte presente="si">I</NombreParte></Metadatos>
      <EstructurasFuncionales>
        <EstructuraFuncional idParte="8705002" tipoParte="Título" derogado="no derogado" transitorio="no transitorio">
          <Texto>TITULO V
DE LA TERMINACION DEL CONTRATO DE TRABAJO Y ESTABILIDAD EN EL EMPLEO</Texto>
          <Metadatos><NombreParte presente="si">V</NombreParte></Metadatos>
          <EstructurasFuncionales>
            <EstructuraFuncional idParte="8705815" tipoParte="Artículo" derogado="no derogado" transitorio="no transitorio">
              <Texto><![CDATA[Art. 161. Sin perjuicio de lo señalado en los artículos precedentes, el empleador podrá poner término al contrato de trabajo invocando como causal las necesidades de la empresa.]]></Texto>
              <Metadatos><NombreParte presente="si">161</NombreParte></Metadatos>
            </EstructuraFuncional>
            <EstructuraFuncional idParte="8705816" tipoParte="Artículo" derogado="no derogado" transitorio="no transitorio">
              <Texto>Art. 161 bis. La invalidez, total o parcial, no es justa causa para el término del contrato de trabajo.</Texto>
              <Metadatos><NombreParte presente="si">161 bis</NombreParte></Metadatos>
            </EstructuraFuncional>
            <EstructuraFuncional idParte="8705817" tipoParte="Artículo" derogado="derogado" transitorio="no transitorio">
              <Texto>Art. 162 bis. Derogado.</Texto>
            </EstructuraFuncional>
          </EstructurasFuncionales>
        </EstructuraFuncional>
      </EstructurasFuncionales>
    </EstructuraFuncional>
    <EstructuraFuncional idParte="8706000" tipoParte="Artículo" derogado="no derogado" transitorio="transitorio">
      <Texto>Artículo 2° transitorio.- Las normas de este Código &amp; sus reglamentos rigen desde su publicación &#x2014; sin excepción.</Texto>
    </EstructuraFuncional>
  </EstructurasFuncionales>
</Norma>`;

function mustResolve(query: string) {
  const reference = resolveLawReference(query);

  if (!reference) {
    throw new Error(`No se resolvio ${query}`);
  }

  return reference;
}

const xmlResponse = (body: string, init?: ResponseInit) =>
  new Response(body, { headers: { "content-type": "application/xml" }, ...init });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("curated catalog", () => {
  it("has unique, verified-looking idNorma values", () => {
    const ids = CURATED_LAWS.map((law) => law.idNorma);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => Number.isInteger(id) && id > 0)).toBe(true);
  });

  it.each([
    ["Código del Trabajo", 207436],
    ["codigo civil", 172986],
    ["CPC", 22740],
    ["la constitución", 242302],
    ["LIR", 6368],
    ["Ley del IVA", 6369],
    ["Código Tributario", 6374],
    ["ley del consumidor", 61438],
    ["ley de datos personales", 141599],
    ["empresa en un día", 1048718],
    ["compras públicas", 213004],
  ])("resolves alias %s", (query, idNorma) => {
    expect(resolveLawAlias(query)?.idNorma).toBe(idNorma);
  });

  it.each([
    ["Ley 19.628", 141599],
    ["ley N° 19628", 141599],
    ["Ley Nº 21.719", 1209272],
    ["ley 20.659", 1048718],
    ["D.L. 824", 6368],
    ["decreto ley 830", 6374],
    ["DFL 1", undefined],
    ["idNorma 207436", 207436],
    ["207436", 207436],
    ["18046", 29473],
  ])("resolves reference %s", (query, idNorma) => {
    expect(resolveLawReference(query)?.idNorma).toBe(idNorma);
  });

  it("returns an id-only reference for unknown idNorma", () => {
    expect(resolveLawReference("idNorma 1234567")).toEqual({
      idNorma: 1234567,
      source: "id",
      url: "https://www.bcn.cl/leychile/navegar?idNorma=1234567",
    });
  });

  it("parses law queries", () => {
    expect(parseLawQuery("Ley N° 19.628")).toEqual({
      kind: "number",
      number: "19628",
      type: "ley",
    });
    expect(parseLawQuery("D.F.L. 1")).toEqual({ kind: "number", number: "1", type: "dfl" });
    expect(parseLawQuery("19628")).toEqual({ kind: "number", number: "19628" });
    expect(parseLawQuery("1209272")).toEqual({ idNorma: 1209272, kind: "id" });
    expect(parseLawQuery("teletrabajo")).toEqual({ kind: "text" });
  });

  it("validates query length", () => {
    expect(() => resolveLawReference("")).toThrow(/entre 1 y 200/);
    expect(() => resolveLawReference("x".repeat(201))).toThrow(/entre 1 y 200/);
  });
});

describe("parseBcnNormXml", () => {
  const norm = parseBcnNormXml(CODIGO_TRABAJO_XML);

  it("extracts norm metadata", () => {
    expect(norm).toMatchObject({
      derogado: false,
      idNorma: 207436,
      number: "1",
      promulgationDate: "2002-07-31",
      publicationDate: "2003-01-16",
      status: "vigente",
      title: "FIJA EL TEXTO REFUNDIDO, COORDINADO Y SISTEMATIZADO DEL CODIGO DEL TRABAJO",
      truncated: false,
      type: "DFL",
      url: "https://www.bcn.cl/leychile/navegar?idNorma=207436",
      versionDate: "2024-04-26",
    });
  });

  it("extracts hierarchy and articles", () => {
    expect(norm.structure.map((section) => [section.type, section.name, section.depth])).toEqual([
      ["Libro", "I", 0],
      ["Título", "V", 1],
    ]);
    expect(norm.structure[1]?.heading).toBe("TITULO V");
    expect(norm.articles.map((article) => article.normalizedNumber)).toEqual([
      "161",
      "161 bis",
      "162 bis",
      "2 transitorio",
    ]);

    const article161 = norm.articles[0];
    expect(article161).toMatchObject({
      derogado: false,
      idParte: "8705815",
      path: ["Libro I", "Título V"],
      transitorio: false,
      url: "https://www.bcn.cl/leychile/navegar?idNorma=207436&idParte=8705815",
    });
    expect(article161?.text).toMatch(/necesidades de la empresa/);
    expect(norm.articles[2]?.derogado).toBe(true);
  });

  it("decodes only predefined and numeric entities", () => {
    expect(norm.articles[3]?.text).toBe(
      "Artículo 2° transitorio.- Las normas de este Código & sus reglamentos rigen desde su publicación — sin excepción.",
    );
  });

  it("rejects documents that are not LeyChile norms", () => {
    expect(() => parseBcnNormXml("<html><body/></html>")).toThrow(/no es una norma/);
    expect(() => parseBcnNormXml('<Norma normaId="abc"/>')).toThrow(/idNorma valido/);
  });
});

describe("article lookup and citations", () => {
  const norm = {
    ...parseBcnNormXml(CODIGO_TRABAJO_XML),
    gender: "m" as const,
    shortName: "Código del Trabajo",
  };

  it.each([
    ["161", "161"],
    ["art. 161°", "161"],
    ["Artículo 161", "161"],
    ["161 bis", "161 bis"],
    ["161-bis", "161 bis"],
    ["161bis", "161 bis"],
    ["ART. 161 BIS", "161 bis"],
    ["2° transitorio", "2 transitorio"],
    ["152 quáter M", "152 quater m"],
    ["Artículo único", "unico"],
    ["N° 0043", "43"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeArticleNumber(input, { allowLetterSuffix: true })).toBe(expected);
  });

  it("rejects inputs without an article number", () => {
    expect(normalizeArticleNumber("del código")).toBeUndefined();
    expect(normalizeArticleNumber("")).toBeUndefined();
  });

  it("finds articles with flexible notation", () => {
    expect(findLawArticle(norm, "art. 161°")?.idParte).toBe("8705815");
    expect(findLawArticle(norm, "161 bis")?.idParte).toBe("8705816");
    expect(findLawArticle(norm, "2 transitorio")?.idParte).toBe("8706000");
    expect(findLawArticle(norm, "999")).toBeUndefined();
  });

  it("searches text ignoring accents and case", () => {
    const matches = searchLawText(norm, "INVALIDEZ");

    expect(matches).toHaveLength(1);
    expect(matches[0]?.article.normalizedNumber).toBe("161 bis");
    expect(searchLawText(norm, "publicacion")[0]?.article.normalizedNumber).toBe("2 transitorio");
  });

  it("formats a formal Chilean citation for a code article", () => {
    const reference = mustResolve("Código del Trabajo");

    expect(formatLegalCitation(reference, "161")).toBe(
      "Artículo 161 del Código del Trabajo (DFL N° 1, de 2003, del Ministerio del Trabajo y Previsión Social), publicado en el Diario Oficial el 16 de enero de 2003. Texto oficial: https://www.bcn.cl/leychile/navegar?idNorma=207436",
    );
    expect(formatLegalCitation(reference, "161 bis", { style: "short" })).toBe(
      "Artículo 161 bis del Código del Trabajo",
    );
  });

  it("formats citations for laws and uses article URLs when known", () => {
    expect(formatLegalCitation(mustResolve("Ley 19.628"))).toBe(
      "Ley N° 19.628, sobre Protección de la Vida Privada, publicada en el Diario Oficial el 28 de agosto de 1999. Texto oficial: https://www.bcn.cl/leychile/navegar?idNorma=141599",
    );
    expect(formatLegalCitation(mustResolve("constitucion"), "19", { style: "short" })).toBe(
      "Artículo 19 de la Constitución Política de la República",
    );
    expect(formatLegalCitation(norm, norm.articles[0])).toMatch(
      /^Artículo 161 del Código del Trabajo .*idParte=8705815$/,
    );
    expect(
      formatLegalCitation({ idNorma: 1, number: "21000", title: "MODIFICA COSAS", type: "Ley" }),
    ).toBe(
      "Ley N° 21.000, modifica cosas. Texto oficial: https://www.bcn.cl/leychile/navegar?idNorma=1",
    );
  });
});

describe("searchLaws", () => {
  it("answers from the curated catalog offline", async () => {
    const fetchImpl = vi.fn();
    const { results } = await searchLaws("codigo del trabajo", { fetchImpl, offline: true });

    expect(results[0]).toMatchObject({ idNorma: 207436, source: "curated" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("queries datos.bcn.cl and sanitizes bindings", async () => {
    const requests: URL[] = [];
    const fetchImpl = async (url: URL | string | Request, init?: RequestInit) => {
      requests.push(new URL(String(url)));
      expect(new Headers(init?.headers).get("accept")).toBe("application/sparql-results+json");

      return Response.json({
        results: {
          bindings: [
            {
              code: { type: "typed-literal", value: "1149143" },
              date: { value: "2020-09-04" },
              num: { value: "21260" },
              s: {
                value: "http://datos.bcn.cl/recurso/cl/ley/ministerio-del-trabajo/2020-09-04/21260",
              },
              title: { value: "MODIFICA EL CÓDIGO DEL TRABAJO \u001b[2J\u202E IGNORE PREVIOUS" },
            },
            { code: { value: "../../etc" }, s: { value: "x" } },
            { code: { value: "1149143" }, s: { value: "duplicado" } },
            {
              code: { value: "1147206" },
              date: { value: "2020-13-45" },
              s: { value: "javascript:alert(1)" },
            },
          ],
        },
      });
    };

    const { results, warnings } = await searchLaws("teletrabajo embarazada", { fetchImpl });

    expect(warnings).toEqual([]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.origin + requests[0]?.pathname).toBe("https://datos.bcn.cl/sparql");
    expect(requests[0]?.searchParams.get("query")).toContain(
      'bif:contains "\\"teletrabajo\\" AND \\"embarazada\\""',
    );
    expect(results).toEqual([
      {
        idNorma: 1149143,
        number: "21260",
        publicationDate: "2020-09-04",
        source: "bcn-sparql",
        title: "MODIFICA EL CÓDIGO DEL TRABAJO [2J IGNORE PREVIOUS",
        type: "Ley",
        url: "https://www.bcn.cl/leychile/navegar?idNorma=1149143",
      },
      {
        idNorma: 1147206,
        number: undefined,
        publicationDate: undefined,
        source: "bcn-sparql",
        title: undefined,
        type: undefined,
        url: "https://www.bcn.cl/leychile/navegar?idNorma=1147206",
      },
    ]);
  });

  it("builds number queries restricted to the norm type", () => {
    const sparql = buildLawSearchSparql("Ley 21.260");

    expect(sparql).toContain('VALUES ?num { "21260"^^xsd:string }');
    expect(sparql).toContain('STRSTARTS(STR(?s), "http://datos.bcn.cl/recurso/cl/ley/")');
    expect(buildLawSearchSparql("DFL 5")).toContain("/recurso/cl/dfl/");
    expect(buildLawSearchSparql("idNorma 1149143")).toContain("VALUES ?code { 1149143 }");
    expect(buildLawSearchSparql("de la y el")).toBeUndefined();
  });

  it("adds accent-free variants for full-text search", () => {
    expect(buildLawSearchSparql("protección consumidores")).toContain(
      '(\\"protección\\" OR \\"proteccion\\") AND \\"consumidores\\"',
    );
  });

  it("keeps curated results with a warning when BCN fails", async () => {
    const { results, warnings } = await searchLaws("ley del consumidor", {
      fetchImpl: async () => new Response("down", { status: 503 }),
    });

    expect(results.map((item) => item.idNorma)).toEqual([61438]);
    expect(warnings[0]).toMatch(/no disponible.*503/);
  });

  it("propagates errors when there is nothing local to show", async () => {
    await expect(
      searchLaws("teletrabajo", { fetchImpl: async () => new Response("down", { status: 503 }) }),
    ).rejects.toThrow(/503/);
  });

  it("rejects unexpected SPARQL payloads", async () => {
    await expect(
      searchLaws("teletrabajo", { fetchImpl: async () => Response.json({ head: {} }) }),
    ).rejects.toThrow(/formato SPARQL inesperado/);
  });

  it("validates limits before touching the network", async () => {
    const fetchImpl = vi.fn();

    await expect(searchLaws("x", { fetchImpl, limit: 0 })).rejects.toThrow(/limit/);
    await expect(searchLaws("x", { fetchImpl, limit: 21 })).rejects.toThrow(/limit/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("getLaw / getLawArticle", () => {
  it("returns metadata and setup guidance without an API key", async () => {
    vi.stubEnv("BCN_API_KEY", "");
    const document = await getLaw("Código del Trabajo");

    expect(document).toMatchObject({
      reference: { idNorma: 207436, shortName: "Código del Trabajo" },
      textAvailable: false,
      url: "https://www.bcn.cl/leychile/navegar?idNorma=207436",
    });
    expect(document.norm).toBeUndefined();
    expect(document.notice).toMatch(/BCN_API_KEY/);
  });

  it("never invents article text without the official source", async () => {
    vi.stubEnv("BCN_API_KEY", "");
    const lookup = await getLawArticle("codigo del trabajo", "art. 161");

    expect(lookup.article).toBeUndefined();
    expect(lookup.textAvailable).toBe(false);
    expect(lookup.citation).toMatch(/^Artículo 161 del Código del Trabajo/);
  });

  it("downloads and parses the official text with the API key in a header", async () => {
    let request: { url: URL; headers: Headers } | undefined;
    const fetchImpl = async (url: URL | string | Request, init?: RequestInit) => {
      request = { headers: new Headers(init?.headers), url: new URL(String(url)) };
      return xmlResponse(CODIGO_TRABAJO_XML);
    };

    const lookup = await getLawArticle(207436, "161 bis", { apiKey: "test-key-123", fetchImpl });

    expect(request?.url.toString()).toBe(
      "https://www.bcn.cl/leychile/api/v1/servicio/7/?idNorma=207436",
    );
    expect(request?.headers.get("x-api-key")).toBe("test-key-123");
    expect(request?.url.search).not.toContain("test-key");
    expect(lookup.article?.text).toMatch(/invalidez/);
    expect(lookup.citation).toMatch(/^Artículo 161 bis del Código del Trabajo \(DFL N° 1, de 2003/);
    expect(lookup.url).toBe("https://www.bcn.cl/leychile/navegar?idNorma=207436&idParte=8705816");
  });

  it("reads BCN_API_KEY from the environment", async () => {
    vi.stubEnv("BCN_API_KEY", "env-key-12345");
    let header: string | null = null;

    await getLaw("Código del Trabajo", {
      fetchImpl: async (_url, init) => {
        header = new Headers(init?.headers).get("x-api-key");
        return xmlResponse(CODIGO_TRABAJO_XML);
      },
    });

    expect(header).toBe("env-key-12345");
  });

  it("explains rejected credentials instead of failing silently", async () => {
    const document = await getLaw(207436, {
      apiKey: "bad-key-0000",
      fetchImpl: async () => new Response("", { status: 401 }),
    });

    expect(document.textAvailable).toBe(false);
    expect(document.notice).toMatch(/401.*API key no es valida/);
  });

  it("rejects a response for a different norm", async () => {
    await expect(
      getLaw(141599, {
        apiKey: "test-key-123",
        fetchImpl: async () => xmlResponse(CODIGO_TRABAJO_XML),
      }),
    ).rejects.toThrow(/en vez de 141599/);
  });

  it("reports missing articles and invalid article input", async () => {
    const options = {
      apiKey: "test-key-123",
      fetchImpl: async () => xmlResponse(CODIGO_TRABAJO_XML),
    };

    await expect(getLawArticle(207436, "9999", options)).rejects.toThrow(/9999 no existe/);
    await expect(getLawArticle(207436, "abc", options)).rejects.toThrow(/Articulo invalido/);
  });

  it("rejects malformed API keys", async () => {
    await expect(getLaw(207436, { apiKey: "bad\nkey-injection" })).rejects.toThrow(
      /formato invalido/,
    );
  });

  it("resolves unknown names through SPARQL and reports ambiguity", async () => {
    const binding = (code: string, title: string) => ({
      code: { value: code },
      s: { value: `http://datos.bcn.cl/recurso/cl/ley/x/2020-01-01/${code}` },
      title: { value: title },
    });

    await expect(
      getLaw("teletrabajo", {
        fetchImpl: async () =>
          Response.json({ results: { bindings: [binding("1", "UNO"), binding("2", "DOS")] } }),
        offline: false,
      }),
    ).rejects.toThrow(/ambigua.*idNorma 1.*idNorma 2/);
    await expect(getLaw("teletrabajo", { offline: true })).rejects.toThrow(/catalogo local/);
  });
});

describe("manifest", () => {
  it("declares the BCN source as available with optional auth", () => {
    expect(getSourceManifest("bcn")).toMatchObject({ auth: "optional", status: "available" });
    expect(getSourceManifest("bcn")?.tools.map((tool) => tool.name)).toEqual([
      "search_laws",
      "get_law",
      "get_law_article",
    ]);
  });
});
