import { describe, expect, it } from "vitest";

import {
  calculateInvoiceTotals,
  calculateIvaFromNet,
  calculateIvaFromTotal,
} from "../src/index.js";

describe("iva (DL 825)", () => {
  it("calculates 19% IVA from net and from total keeping exact peso identity", () => {
    const fromNet = calculateIvaFromNet(100_000);
    expect(fromNet).toMatchObject({ iva: 19_000, net: 100_000, rate: 0.19, total: 119_000 });

    const fromTotal = calculateIvaFromTotal(119_000);
    expect(fromTotal).toMatchObject({ iva: 19_000, net: 100_000, rate: 0.19, total: 119_000 });

    // Invariante: para cualquier total entero, net + iva === total.
    for (let total = 0; total <= 500_000; total += 997) {
      const result = calculateIvaFromTotal(total);
      expect(result.net + result.iva).toBe(total);
    }
  });

  it("computes mixed taxable and exempt invoice totals", () => {
    const invoice = calculateInvoiceTotals([
      { description: "Licencia SaaS", quantity: 2, unitPrice: 50_000 },
      { description: "Capacitacion exenta", exempt: true, quantity: 1, unitPrice: 80_000 },
      {
        description: "Soporte con IVA incluido",
        quantity: 1,
        unitPrice: 119_000,
        unitPriceIncludesIva: true,
      },
    ]);

    expect(invoice.netTaxable).toBe(200_000);
    expect(invoice.netExempt).toBe(80_000);
    expect(invoice.iva).toBe(38_000);
    expect(invoice.total).toBe(318_000);
  });

  it("rejects negative amounts or invalid rates", () => {
    expect(() => calculateIvaFromNet(-100)).toThrow(/invalido/);
    expect(() => calculateIvaFromTotal(1000, { rate: 1.5 })).toThrow(/Tasa/);
    expect(() => calculateInvoiceTotals([{ quantity: -1, unitPrice: 1000 }])).toThrow(/Cantidad/);
  });
});
