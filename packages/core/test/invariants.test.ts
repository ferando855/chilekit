import { describe, expect, it } from "vitest";

import {
  addLegalDeadline,
  amountToWords,
  calculateFiniquito,
  calculateHonorariosFromGross,
  calculateHonorariosFromNet,
  calculateImpuestoUnico,
  calculateIvaFromNet,
  calculateIvaFromTotal,
  calculateRutCheckDigit,
  calculateSalary,
  calculateUfLoan,
  countLegalDays,
  formatRut,
  isLegalBusinessDay,
  sanitizeText,
  sanitizeUrl,
  solveGrossFromNet,
  validateRut,
} from "../src/index.js";

// PRNG deterministico (Mulberry32) para property-based testing sin dependencias externas.
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const item = items[randomInt(rng, 0, items.length - 1)];

  if (item === undefined) {
    throw new Error("Expected non-empty array");
  }

  return item;
}

describe("property-based invariants (@chilekit/core)", () => {
  it("RUT: detects any single-digit corruption and formatRut is idempotent across 500 RUTs", () => {
    const rng = createRng(0x1810_1810);

    for (let i = 0; i < 500; i += 1) {
      const body = String(randomInt(rng, 1_000_000, 99_999_999));
      const dv = calculateRutCheckDigit(body);
      const raw = `${body}-${dv}`;
      const validated = validateRut(raw);

      expect(validated.valid).toBe(true);
      expect(validated.formatted).toBeDefined();
      expect(formatRut(validated.formatted ?? "")).toBe(validated.formatted);

      // Mutar cualquier digito del cuerpo debe invalidar el RUT (propiedad modulo 11).
      const pos = randomInt(rng, 0, body.length - 1);
      const originalDigit = Number(body[pos]);
      const mutatedDigit = (originalDigit + randomInt(rng, 1, 9)) % 10;
      const corrupted = `${body.slice(0, pos)}${mutatedDigit}${body.slice(pos + 1)}-${dv}`;

      expect(validateRut(corrupted).valid).toBe(false);
    }
  });

  it("Honorarios: gross === net + retention and net -> gross round-trip across 300 random cases", () => {
    const rng = createRng(0x21133);
    const years = [2020, 2023, 2025, 2026, 2027, 2028, 2030];

    for (let i = 0; i < 300; i += 1) {
      const year = pick(rng, years);
      const amount = randomInt(rng, 1_000, 25_000_000);

      const fromGross = calculateHonorariosFromGross(amount, { year });
      expect(fromGross.gross).toBe(fromGross.net + fromGross.retention);
      expect(fromGross.net).toBeLessThanOrEqual(fromGross.gross);

      const fromNet = calculateHonorariosFromNet(amount, { year });
      expect(fromNet.gross).toBe(fromNet.net + fromNet.retention);
      expect(Math.abs(fromNet.net - amount)).toBeLessThanOrEqual(1);
    }
  });

  it("IVA: net + iva === total across 300 random amounts", () => {
    const rng = createRng(0x825);

    for (let i = 0; i < 300; i += 1) {
      const amount = randomInt(rng, 0, 50_000_000);
      const fromNet = calculateIvaFromNet(amount);
      expect(fromNet.net + fromNet.iva).toBe(fromNet.total);

      const fromTotal = calculateIvaFromTotal(amount);
      expect(fromTotal.net + fromTotal.iva).toBe(fromTotal.total);
    }
  });

  it("Payroll: net salary is monotonic in baseSalary and employer cost >= totalGross >= netSalary", () => {
    const rng = createRng(0x21735);
    const uf = 39_500;
    const utm = 71_721;

    let prevNet = -1;
    for (let base = 400_000; base <= 12_000_000; base += 175_000) {
      const res = calculateSalary({ afp: "uno", baseSalary: base, uf, utm });
      expect(res.netSalary).toBeGreaterThanOrEqual(prevNet);
      expect(res.employerCost.totalEmployerCost).toBeGreaterThanOrEqual(res.income.totalGross);
      expect(res.income.totalGross).toBeGreaterThanOrEqual(res.netSalary);
      prevNet = res.netSalary;
    }

    for (let i = 0; i < 25; i += 1) {
      const targetNet = randomInt(rng, 450_000, 8_000_000);
      const solved = solveGrossFromNet(targetNet, { afp: "habitat", uf, utm });
      expect(Math.abs(solved.netSalary - targetNet)).toBeLessThanOrEqual(1);
    }

    // Impuesto unico: siempre 0 <= tax < taxableIncomeClp para toda base positiva.
    for (let i = 0; i < 100; i += 1) {
      const base = randomInt(rng, 1, 50_000_000);
      const iusc = calculateImpuestoUnico(base, utm);
      expect(iusc.tax).toBeGreaterThanOrEqual(0);
      expect(iusc.tax).toBeLessThan(base);
    }
  });

  it("UF Loan: schedule amortizes exact principal to 0 UF and matches total interest", () => {
    const loan = calculateUfLoan({
      annualRatePercent: 4.8,
      includeSchedule: true,
      monthlyInsuranceUf: 0.65,
      principalUf: 3_000,
      ufValue: 39_500,
      years: 20,
    });

    expect(loan.months).toBe(240);
    expect(loan.schedule).toHaveLength(240);
    expect(loan.schedule?.[239]?.remainingBalanceUf).toBe(0);
    expect(loan.totalInterestUf).toBeGreaterThan(1_000);
    expect(loan.clp?.principalClp).toBe(3_000 * 39_500);
    expect(loan.clp?.projectedMonthlyClpByYear.map((item) => item.year)).toEqual([1, 5, 10, 20]);

    const sumPrincipal = (loan.schedule ?? []).reduce((acc, row) => acc + row.principalUf, 0);
    expect(sumPrincipal).toBeCloseTo(3_000, 1);

    // Tasa 0%: dividendo exacto = principal / meses, interes = 0.
    const zeroRate = calculateUfLoan({ annualRatePercent: 0, principalUf: 120, years: 1 });
    expect(zeroRate.monthlyPaymentUf).toBe(10);
    expect(zeroRate.totalInterestUf).toBe(0);
  });

  it("Legal deadlines: dueDate is always a legal business day and round-trips with countLegalDays", () => {
    const rng = createRng(0x19880);
    const holidays = ["2026-01-01", "2026-05-01", "2026-05-21", "2026-09-18", "2026-09-19"];
    const profiles = ["judicial", "administrativo", "bancario"] as const;

    for (let i = 0; i < 60; i += 1) {
      const profile = pick(rng, profiles);
      const month = String(randomInt(rng, 1, 11)).padStart(2, "0");
      const day = String(randomInt(rng, 1, 28)).padStart(2, "0");
      const from = `2026-${month}-${day}`;
      const days = randomInt(rng, 1, 45);

      const added = addLegalDeadline(from, days, { holidays, profile });
      expect(isLegalBusinessDay(added.dueDate, profile, holidays)).toBe(true);
      expect(countLegalDays(from, added.dueDate, { holidays, profile }).days).toBe(days);
    }
  });

  it("Finiquito: non-negative totals and AFC deduction never produces negative indemnity", () => {
    const fin = calculateFiniquito({
      afcEmployerDeduction: 99_999_999,
      causal: "art-161-1",
      endDate: "2026-06-01",
      monthlyBaseSalary: 1_000_000,
      noticeGiven: true,
      startDate: "2025-01-01",
    });

    expect(fin.yearsOfService.netAmount).toBe(0);
    expect(fin.totalFiniquito).toBeGreaterThanOrEqual(0);
  });

  it("Sanitization & Words: hostile strings never leak control/bidi chars or dangerous URLs", () => {
    const rng = createRng(0xbadc0de);
    const hostileAlphabet = [
      "a",
      " ",
      "\u001b",
      "\u0000",
      "\u202e",
      "\u2066",
      "\u200b",
      "\n",
      "ñ",
      "1",
    ];

    for (let i = 0; i < 200; i += 1) {
      const len = randomInt(rng, 1, 800);
      let input = "";
      for (let j = 0; j < len; j += 1) {
        input += pick(rng, hostileAlphabet);
      }

      const clean = sanitizeText(input, { maxLength: 100, singleLine: true });
      expect(clean.length).toBeLessThanOrEqual(100);
      expect(clean).not.toMatch(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: verifica que no escapen caracteres de control
        /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/,
      );
    }

    for (const badUrl of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
      "ftp://example.com/a",
    ]) {
      expect(sanitizeUrl(badUrl)).toBeUndefined();
    }

    expect(amountToWords(1_000_000, "clp").words).toBe("un millón de pesos");
  });
});
