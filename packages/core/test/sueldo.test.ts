import { describe, expect, it } from "vitest";

import {
  AFP_COMMISSIONS_2026,
  calculateImpuestoUnico,
  calculateSalary,
  IUSC_BRACKETS,
  PAYROLL_DEFAULTS_2026,
  solveGrossFromNet,
} from "../src/index.js";

const SAMPLE_UF = 39_500;
const SAMPLE_UTM = 71_721;

describe("Impuesto Unico de Segunda Categoria (SII)", () => {
  it("is strictly continuous across every bracket boundary", () => {
    for (let i = 1; i < IUSC_BRACKETS.length; i += 1) {
      const prev = IUSC_BRACKETS[i - 1];
      const curr = IUSC_BRACKETS[i];

      if (!prev || !curr) {
        throw new Error("Expected adjacent brackets");
      }

      const boundaryUtm = curr.fromUtm;
      const taxPrev = boundaryUtm * prev.factor - prev.deductionUtm;
      const taxCurr = boundaryUtm * curr.factor - curr.deductionUtm;

      expect(taxCurr).toBeCloseTo(taxPrev, 6);
    }
  });

  it("exempts incomes up to 13.5 UTM and progresses monotonically", () => {
    const exempt = calculateImpuestoUnico(Math.floor(13.5 * SAMPLE_UTM), SAMPLE_UTM);
    expect(exempt.bracket).toBe(1);
    expect(exempt.tax).toBe(0);

    // Ejemplo SII: $1.500.000 con UTM $71.721 -> tramo 2 (4%, rebaja 0.54 UTM).
    const tr2 = calculateImpuestoUnico(1_500_000, SAMPLE_UTM);
    expect(tr2.bracket).toBe(2);
    expect(tr2.tax).toBe(Math.round(1_500_000 * 0.04 - 0.54 * SAMPLE_UTM));

    // Monotonicidad estricta desde 0 hasta 400 UTM.
    let prevTax = 0;
    for (let utmMult = 0; utmMult <= 400; utmMult += 5) {
      const result = calculateImpuestoUnico(Math.round(utmMult * SAMPLE_UTM), SAMPLE_UTM);
      expect(result.tax).toBeGreaterThanOrEqual(prevTax);
      expect(result.tax).toBeLessThanOrEqual(result.taxableIncomeClp);
      prevTax = result.tax;
    }
  });
});

describe("calculateSalary & solveGrossFromNet", () => {
  it("calculates minimum wage liquid salary and employer cost with 2026 defaults", () => {
    const result = calculateSalary({
      afp: "uno",
      baseSalary: PAYROLL_DEFAULTS_2026.minimumWage,
      gratification: "none",
      uf: SAMPLE_UF,
      utm: SAMPLE_UTM,
    });

    expect(result.deductions.impuestoUnico.tax).toBe(0);
    expect(result.deductions.afpMandatory).toBe(
      Math.round(PAYROLL_DEFAULTS_2026.minimumWage * 0.1),
    );
    expect(result.deductions.afpCommission).toBe(
      Math.round(PAYROLL_DEFAULTS_2026.minimumWage * AFP_COMMISSIONS_2026.uno),
    );
    expect(result.deductions.healthTotal).toBe(
      Math.round(PAYROLL_DEFAULTS_2026.minimumWage * 0.07),
    );
    expect(result.deductions.afcEmployee).toBe(
      Math.round(PAYROLL_DEFAULTS_2026.minimumWage * 0.006),
    );
    expect(result.netSalary).toBe(result.income.totalGross - result.deductions.totalDeductions);
    expect(result.employerCost.totalEmployerCost).toBeGreaterThan(result.income.totalGross);
    expect(result.employerCost.costToNetRatio).toBeGreaterThan(1.2);
  });

  it("caps AFP/Health at 90 UF and AFC at 135.2 UF, and does not deduct Isapre excess from tax base", () => {
    const high = calculateSalary({
      afp: "habitat",
      baseSalary: 6_000_000,
      gratification: "legal-tope",
      health: { planUf: 10, system: "isapre" },
      uf: SAMPLE_UF,
      utm: SAMPLE_UTM,
    });

    expect(high.capsApplied.afpHealthCapped).toBe(true);
    expect(high.capsApplied.afcCapped).toBe(true);
    expect(high.capsApplied.gratificationCapped).toBe(true);

    const afpCapClp = Math.round(90 * SAMPLE_UF);
    const afcCapClp = Math.round(135.2 * SAMPLE_UF);
    expect(high.deductions.afpMandatory).toBe(Math.round(afpCapClp * 0.1));
    expect(high.deductions.afcEmployee).toBe(Math.round(afcCapClp * 0.006));
    // Plan Isapre 10 UF ($395.000) supera 7% del tope 90 UF ($248.850): el adicional no rebaja base tributable.
    expect(high.deductions.healthAdditional).toBeGreaterThan(0);
    expect(high.deductions.taxableBaseForTax).toBe(
      high.income.grossTaxable -
        high.deductions.afpTotal -
        high.deductions.healthLegal -
        high.deductions.afcEmployee,
    );
  });

  it("handles plazo-fijo AFC (0% employee, 3% employer) and APV tax cap", () => {
    const result = calculateSalary({
      afp: "modelo",
      apv: 3_000_000,
      baseSalary: 3_000_000,
      contractType: "plazo-fijo",
      gratification: "none",
      uf: SAMPLE_UF,
      utm: SAMPLE_UTM,
    });

    expect(result.deductions.afcEmployee).toBe(0);
    expect(result.employerCost.afcEmployer).toBe(Math.round(3_000_000 * 0.03));
    expect(result.capsApplied.apvTaxDeductionCapped).toBe(true);
  });

  it("solves gross salary from target net within +-1 peso across Fonasa, Isapre and high brackets", () => {
    const targets = [500_000, 1_000_000, 1_850_000, 3_500_000, 7_500_000];

    for (const target of targets) {
      const solved = solveGrossFromNet(target, {
        afp: "modelo",
        gratification: "legal-tope",
        health: target > 2_000_000 ? { planUf: 6.5, system: "isapre" } : { system: "fonasa" },
        nonTaxableAllowances: 80_000,
        uf: SAMPLE_UF,
        utm: SAMPLE_UTM,
      });

      expect(Math.abs(solved.netSalary - target)).toBeLessThanOrEqual(1);
      expect(solved.roundingDifference).toBe(solved.netSalary - target);
      expect(solved.employerCost.totalEmployerCost).toBeGreaterThan(solved.netSalary);
    }
  });
});
