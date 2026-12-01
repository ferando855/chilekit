import { describe, expect, it } from "vitest";

import {
  calculateHonorariosFromGross,
  calculateHonorariosFromNet,
  compareHonorariosYears,
  getHonorariosRetentionRate,
} from "../src/index.js";

describe("honorarios (Ley 21.133)", () => {
  it("returns exact legal retention rates across 2019-2028+", () => {
    expect(getHonorariosRetentionRate(2018)).toBe(0.1);
    expect(getHonorariosRetentionRate(2019)).toBe(0.1);
    expect(getHonorariosRetentionRate(2024)).toBe(0.1375);
    expect(getHonorariosRetentionRate(2025)).toBe(0.145);
    expect(getHonorariosRetentionRate(2026)).toBe(0.1525);
    expect(getHonorariosRetentionRate(2027)).toBe(0.16);
    expect(getHonorariosRetentionRate(2028)).toBe(0.17);
    expect(getHonorariosRetentionRate(2035)).toBe(0.17);
  });

  it("calculates gross -> retention + net for SII reference cases", () => {
    const r2026 = calculateHonorariosFromGross(100_000, { year: 2026 });
    expect(r2026.retention).toBe(15_250);
    expect(r2026.net).toBe(84_750);
    expect(r2026.gross).toBe(100_000);
    expect(r2026.ratePercent).toBe(15.25);

    const r2027 = calculateHonorariosFromGross(100_000, { year: 2027 });
    expect(r2027.retention).toBe(16_000);
    expect(r2027.net).toBe(84_000);

    const r2028 = calculateHonorariosFromGross(100_000, { year: 2028 });
    expect(r2028.retention).toBe(17_000);
    expect(r2028.net).toBe(83_000);
  });

  it("solves net -> gross with exact peso round-trip across 500 amounts and years", () => {
    for (const year of [2025, 2026, 2027, 2028]) {
      for (let net = 0; net <= 5_000_000; net += 10_017) {
        const solved = calculateHonorariosFromNet(net, { year });
        const forward = calculateHonorariosFromGross(solved.gross, { year });

        expect(solved.gross).toBe(solved.net + solved.retention);
        expect(forward.net).toBe(solved.net);
        expect(Math.abs(solved.net - net)).toBeLessThanOrEqual(1);
        expect(solved.roundingDifference).toBe(solved.net - net);
      }
    }
  });

  it("compares retention impact across 2025-2028", () => {
    const comparison = compareHonorariosYears(1_000_000, "from-net");

    expect(comparison.map((item) => item.year)).toEqual([2025, 2026, 2027, 2028]);
    // A mayor tasa, el bruto requerido para el mismo liquido crece estrictamente.
    for (let i = 1; i < comparison.length; i += 1) {
      expect(comparison[i]?.gross).toBeGreaterThan(comparison[i - 1]?.gross ?? 0);
    }
  });

  it("validates bounds and custom rates", () => {
    expect(() => calculateHonorariosFromGross(-1)).toThrow(/invalido/);
    expect(() => calculateHonorariosFromNet(100_000, { rate: 1 })).toThrow(/Tasa/);
    expect(() => getHonorariosRetentionRate(1900)).toThrow(/fuera de rango/);

    const custom = calculateHonorariosFromGross(200_000, { rate: 0.2, year: 2026 });
    expect(custom.retention).toBe(40_000);
    expect(custom.net).toBe(160_000);
  });
});
