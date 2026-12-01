import { afterEach, describe, expect, it, vi } from "vitest";

import { createProgram } from "../src/index.js";

async function run(args: string[]) {
  const stdout: string[] = [];
  const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  const program = createProgram().exitOverride();
  program.configureOutput({
    outputError: () => undefined,
    writeErr: () => undefined,
    writeOut: () => undefined,
  });

  try {
    await program.parseAsync(args, { from: "user" });
    return stdout.join("");
  } finally {
    write.mockRestore();
  }
}

describe("cli", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints source search as JSON for agents", async () => {
    const parsed = JSON.parse(await run(["--json", "search", "banco central"]));

    expect(parsed.sources.map((source: { id: string }) => source.id)).toContain("banco-central");
  });

  it("answers holiday lookups offline for bundled years", async () => {
    const parsed = JSON.parse(await run(["feriado", "2026-09-19", "--json"]));

    expect(parsed).toMatchObject({ date: "2026-09-19", isHoliday: true });
  });

  it("returns commune candidates when the query is ambiguous", async () => {
    const parsed = JSON.parse(await run(["comuna", "San", "--json"]));

    expect(parsed.commune).toBeNull();
    expect(parsed.candidates.length).toBeGreaterThan(1);
  });

  it("counts business days and validates RUTs", async () => {
    expect(JSON.parse(await run(["habiles", "2026-09-14", "2026-09-21", "--json"]))).toMatchObject({
      businessDays: 4,
    });
    expect(JSON.parse(await run(["sumar-habiles", "2026-12-30", "3", "--json"]))).toMatchObject({
      date: "2027-01-05",
    });
    expect(JSON.parse(await run(["rut", "12345678-9", "--json"]))).toMatchObject({ valid: false });
  });

  it("accepts region, commune and bank options", async () => {
    expect(
      JSON.parse(await run(["feriado", "2027-06-07", "--region", "Arica", "--json"])),
    ).toMatchObject({ isHoliday: true });
    expect(
      JSON.parse(await run(["sumar-habiles", "2026-12-30", "1", "--bancario", "--json"])),
    ).toMatchObject({ date: "2027-01-04" });
  });

  it("writes amounts in words", async () => {
    expect(JSON.parse(await run(["en-palabras", "1.500.000", "--json"]))).toMatchObject({
      words: "un millón quinientos mil pesos",
    });
    expect(
      JSON.parse(await run(["en-palabras", "200", "uf", "--mayusculas", "--json"])),
    ).toMatchObject({ words: "DOSCIENTAS UNIDADES DE FOMENTO" });
  });

  it("calculates honorarios, IVA, sueldo, finiquito, plazos legales and credito UF offline", async () => {
    expect(
      JSON.parse(
        await run(["honorarios", "1.000.000", "--desde", "liquido", "--anio", "2026", "--json"]),
      ),
    ).toMatchObject({ exactMatch: true, net: 1_000_000, ratePercent: 15.25 });

    expect(JSON.parse(await run(["iva", "119.000", "--desde", "total", "--json"]))).toMatchObject({
      iva: 19_000,
      net: 100_000,
      total: 119_000,
    });

    expect(
      JSON.parse(
        await run([
          "sueldo",
          "2.000.000",
          "--desde",
          "liquido",
          "--afp",
          "modelo",
          "--uf",
          "39500",
          "--utm",
          "71721",
          "--json",
        ]),
      ),
    ).toMatchObject({
      netSalary: 2_000_000,
      parameters: { afpName: "modelo" },
    });

    expect(
      JSON.parse(
        await run([
          "finiquito",
          "2023-03-01",
          "2026-09-10",
          "1.500.000",
          "--causal",
          "art-161-1",
          "--uf",
          "39500",
          "--json",
        ]),
      ),
    ).toMatchObject({
      causal: { code: "art-161-1" },
      yearsOfService: { cappedYears: 4 },
    });

    expect(
      JSON.parse(await run(["plazo", "2026-09-17", "5", "--tipo", "judicial", "--json"])),
    ).toMatchObject({
      dueDate: "2026-09-25",
      profile: "judicial",
    });

    expect(
      JSON.parse(await run(["credito-uf", "3000", "4,8", "20", "--valor-uf", "39500", "--json"])),
    ).toMatchObject({
      months: 240,
      principalUf: 3000,
    });

    expect(
      JSON.parse(await run(["leyes", "codigo del trabajo", "--offline", "--json"])),
    ).toMatchObject({
      results: [expect.objectContaining({ idNorma: 207436 })],
    });

    expect(
      JSON.parse(
        await run(["ley", "codigo del trabajo", "--articulo", "161", "--offline", "--json"]),
      ),
    ).toMatchObject({
      citation: expect.stringContaining("Artículo 161 del Código del Trabajo"),
      reference: { idNorma: 207436 },
      requested: "161",
    });

    expect(JSON.parse(await run(["comuna", "Providensia", "--json"]))).toMatchObject({
      commune: { id: "13123", name: "Providencia" },
      metadata: { annualVacationDays: 15, cut: "13123", regionIsoCode: "CL-RM" },
    });

    expect(
      JSON.parse(
        await run([
          "finiquito",
          "2025-01-01",
          "2026-01-01",
          "1.200.000",
          "--causal",
          "art-159-2",
          "--comuna",
          "Punta Arenas",
          "--json",
        ]),
      ),
    ).toMatchObject({
      vacation: { annualBaseDays: 20 },
    });
  });

  it.each([
    [["feriado", "2026-13-45"]],
    [["feriados", "abc"]],
    [["search", "ipc", "--limit", "abc"]],
    [["datasets", "salud", "--rows", "1000"]],
    [["sumar-habiles", "2026-01-01", "0"]],
    [["habiles", "2026-01-01", "ayer"]],
    [["convertir", "abc", "uf"]],
    [["convertir", "1,234.56", "uf"]],
    [["reajustar", "1000", "2020-02-30"]],
    [["en-palabras", "1500,5", "clp"]],
    [["en-palabras", "10", "yen"]],
    [["honorarios", "100000", "--desde", "otro"]],
    [["plazo", "2026-09-10", "5", "--tipo", "invalido"]],
    [["credito-uf", "3000", "4.8", "99"]],
  ])("rejects invalid arguments: %j", async (args) => {
    await expect(run(args)).rejects.toThrow();
  });
});
