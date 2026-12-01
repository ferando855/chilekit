import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { textJson } from "../src/format.js";
import { createMcpServer } from "../src/index.js";

describe("mcp", () => {
  const client = new Client({ name: "chilekit-test", version: "0.0.0" });

  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createMcpServer().connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  const callJson = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ arguments: args, name });
    const [content] = result.content as Array<{ text: string; type: string }>;

    return { isError: Boolean(result.isError), text: content?.text ?? "" };
  };

  it("exposes the documented tools", async () => {
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual(
      expect.arrayContaining([
        "get_commune_info",
        "get_economic_indicator",
        "get_holiday",
        "get_holidays",
        "get_source_manifest",
        "list_communes",
        "search_chile_sources",
        "search_open_datasets",
        "get_latest_indicators",
        "get_next_holiday",
        "count_business_days",
        "add_business_days",
        "validate_rut",
        "list_regions",
        "convert_currency",
        "adjust_by_uf",
        "get_chile_time",
        "get_time_changes",
        "amount_to_words",
        "calculate_honorarios",
        "calculate_iva",
        "calculate_salary",
        "calculate_finiquito",
        "calculate_legal_deadline",
        "calculate_uf_loan",
        "search_communes_fuzzy",
        "get_commune_metadata",
        "search_laws",
        "get_law",
        "get_law_article",
      ]),
    );
    expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("computes business-day deadlines", async () => {
    const { isError, text } = await callJson("add_business_days", {
      days: 1,
      from: "2026-09-17",
    });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toMatchObject({ date: "2026-09-21" });
  });

  it("applies regional holidays when a location is given", async () => {
    const { text } = await callJson("add_business_days", {
      commune: "Chillán",
      days: 1,
      from: "2026-08-19",
    });

    expect(JSON.parse(text)).toMatchObject({ date: "2026-08-21" });
  });

  it("validates RUTs locally", async () => {
    const { text } = await callJson("validate_rut", { rut: "12.345.678-5" });

    expect(JSON.parse(text)).toMatchObject({ formatted: "12.345.678-5", valid: true });
  });

  it("answers holiday queries from bundled data", async () => {
    const { isError, text } = await callJson("get_holiday", { date: "2026-09-18" });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toMatchObject({ isHoliday: true });
  });

  it("returns tool errors instead of crashing on bad input", async () => {
    const invalid = await callJson("get_holidays", { year: 1492 });
    const ambiguous = await callJson("list_communes", { region: "Los" });

    expect(invalid.isError).toBe(true);
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.text).toMatch(/ambigua/);
  });

  it("formats tool responses as structured content plus JSON text", () => {
    expect(textJson({ ok: true })).toEqual({
      content: [{ text: '{\n  "ok": true\n}', type: "text" }],
      structuredContent: { ok: true },
    });
    expect(textJson([1, 2])).not.toHaveProperty("structuredContent");
  });

  it("executes Chilean domain rule tools offline (honorarios, IVA, salary, finiquito, deadline, UF loan)", async () => {
    const hon = await callJson("calculate_honorarios", {
      amount: 1_000_000,
      mode: "from-net",
      year: 2026,
    });
    expect(hon.isError).toBe(false);
    expect(JSON.parse(hon.text)).toMatchObject({ exactMatch: true, net: 1_000_000 });

    const iva = await callJson("calculate_iva", { amount: 119_000, mode: "from-total" });
    expect(iva.isError).toBe(false);
    expect(JSON.parse(iva.text)).toMatchObject({ iva: 19_000, net: 100_000 });

    const salary = await callJson("calculate_salary", {
      afp: "uno",
      amount: 1_500_000,
      mode: "from-net",
      uf: 39_500,
      utm: 71_721,
    });
    expect(salary.isError).toBe(false);
    expect(Math.abs(JSON.parse(salary.text).netSalary - 1_500_000)).toBeLessThanOrEqual(1);

    const fin = await callJson("calculate_finiquito", {
      causal: "art-161-1",
      end_date: "2026-09-10",
      monthly_base_salary: 1_500_000,
      start_date: "2024-01-01",
    });
    expect(fin.isError).toBe(false);
    expect(JSON.parse(fin.text)).toMatchObject({ yearsOfService: { cappedYears: 3 } });

    const deadline = await callJson("calculate_legal_deadline", {
      days: 5,
      from: "2026-09-17",
      profile: "administrativo",
    });
    expect(deadline.isError).toBe(false);
    expect(JSON.parse(deadline.text)).toMatchObject({ dueDate: "2026-09-25" });

    const loan = await callJson("calculate_uf_loan", {
      annual_rate_percent: 4.8,
      principal_uf: 2_500,
      years: 20,
    });
    expect(loan.isError).toBe(false);
    expect(JSON.parse(loan.text)).toMatchObject({ months: 240, principalUf: 2_500 });

    const fuzzy = await callJson("search_communes_fuzzy", { query: "valpo" });
    expect(fuzzy.isError).toBe(false);
    expect(JSON.parse(fuzzy.text).matches[0]).toMatchObject({
      commune: { name: "Valparaíso" },
      matchType: "alias",
    });

    const meta = await callJson("get_commune_metadata", { commune_or_cut: "12101" });
    expect(meta.isError).toBe(false);
    expect(JSON.parse(meta.text).metadata).toMatchObject({
      annualVacationDays: 20,
      isExtremeZoneVacation: true,
      name: "Punta Arenas",
      timeZone: "America/Punta_Arenas",
    });

    const lawSearch = await callJson("search_laws", {
      offline: true,
      query: "ley 19880",
    });
    expect(lawSearch.isError).toBe(false);
    expect(JSON.parse(lawSearch.text).results[0]).toMatchObject({ idNorma: 210676 });

    const lawArt = await callJson("get_law_article", {
      article: "161",
      id_or_query: "codigo del trabajo",
      offline: true,
    });
    expect(lawArt.isError).toBe(false);
    expect(JSON.parse(lawArt.text)).toMatchObject({
      citation: expect.stringContaining("Artículo 161 del Código del Trabajo"),
      reference: { idNorma: 207436 },
      requested: "161",
    });
  });

  it("returns structured content from real tools", async () => {
    const result = await client.callTool({
      arguments: { rut: "12.345.678-5" },
      name: "validate_rut",
    });

    expect(result.structuredContent).toMatchObject({ valid: true });
  });
});
