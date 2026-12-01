import { describe, expect, it } from "vitest";

import {
  calculateFiniquito,
  calculateProportionalVacation,
  calculateServiceDuration,
} from "../src/index.js";

const HOLIDAYS_2026 = ["2026-09-18", "2026-09-19", "2026-10-12"];

describe("finiquito y vacaciones proporcionales (Codigo del Trabajo)", () => {
  it("computes service duration accurately", () => {
    expect(calculateServiceDuration("2023-03-01", "2026-09-15")).toEqual({
      days: 14,
      months: 6,
      totalCalendarDays: 1294,
      years: 3,
    });
  });

  it("projects pending vacation business days into calendar days including weekends and holidays", () => {
    // 6 meses exactos -> 6 * 1.25 = 7.5 dias habiles pendientes.
    // Termino jueves 2026-09-10 -> proyecta 7 dias habiles desde viernes 11:
    // Vie 11 (1), Lun 14 (2), Mar 15 (3), Mie 16 (4), Jue 17 (5), [Vie 18 feriado, Sab 19, Dom 20], Lun 21 (6), Mar 22 (7).
    // Del 11 al 22 son 12 dias corridos + 0.5 fraccion = 12.5 dias corridos a indemnizar!
    const vac = calculateProportionalVacation({
      endDate: "2026-09-10",
      holidays: HOLIDAYS_2026,
      monthlyBaseSalary: 900_000,
      startDate: "2026-03-10",
    });

    expect(vac.accruedBusinessDays).toBe(7.5);
    expect(vac.wholeBusinessDays).toBe(7);
    expect(vac.fractionalBusinessDays).toBe(0.5);
    expect(vac.holidaysIncluded).toEqual(["2026-09-18"]);
    expect(vac.nonBusinessDaysIncluded).toBe(5); // Sab 12, Dom 13, Vie 18 (feriado), Sab 19, Dom 20
    expect(vac.calendarDaysToPay).toBe(12.5);
    expect(vac.vacationPay).toBe(Math.round((900_000 / 30) * 12.5));
  });

  it("grants 20 annual vacation days in extreme zones and progressive vacation days (art. 68)", () => {
    const extreme = calculateProportionalVacation({
      endDate: "2026-01-01",
      extremeZone: true,
      monthlyBaseSalary: 1_200_000,
      priorCotizedYears: 10,
      startDate: "2022-01-01", // 4 años con empleador actual + 10 previos = 14 años -> +1 dia progresivo
      vacationDaysTaken: 60,
    });

    expect(extreme.annualBaseDays).toBe(20);
    expect(extreme.progressiveExtraDays).toBe(1);
    expect(extreme.annualEntitlementDays).toBe(21);
    expect(extreme.accruedBusinessDays).toBe(84);
    expect(extreme.pendingBusinessDays).toBe(24);
  });

  it("applies >6 months rounding, 11-year cap, 90 UF cap, notice, and AFC deduction on art. 161-1", () => {
    const fin = calculateFiniquito({
      afcEmployerDeduction: 1_500_000,
      causal: "art-161-1",
      endDate: "2026-09-15",
      holidays: HOLIDAYS_2026,
      lastMonthlyRemuneration: 4_500_000,
      monthlyBaseSalary: 3_500_000,
      noticeGiven: false,
      pendingSalaryDays: 15,
      startDate: "2012-01-01", // 14 años, 8 meses -> 15 años, tope 11 años
      uf: 39_500, // tope 90 UF = $3.555.000
      vacationDaysTaken: 210,
    });

    const capClp = Math.round(90 * 39_500);
    expect(fin.severanceCapApplied).toBe(true);
    expect(fin.remunerationUsedForSeverance).toBe(capClp);
    expect(fin.yearsOfService.roundedUpOverSixMonths).toBe(true);
    expect(fin.yearsOfService.computedYears).toBe(15);
    expect(fin.yearsOfService.elevenYearCapApplied).toBe(true);
    expect(fin.yearsOfService.cappedYears).toBe(11);
    expect(fin.yearsOfService.grossAmount).toBe(11 * capClp);
    expect(fin.yearsOfService.afcDeductionApplied).toBe(1_500_000);
    expect(fin.yearsOfService.netAmount).toBe(11 * capClp - 1_500_000);
    expect(fin.noticeIndemnity.eligible).toBe(true);
    expect(fin.noticeIndemnity.amount).toBe(capClp);
    expect(fin.pendingSalary.amount).toBe(Math.round((4_500_000 / 30) * 15));
    expect(fin.totalFiniquito).toBe(
      fin.yearsOfService.netAmount +
        fin.noticeIndemnity.amount +
        fin.vacation.vacationPay +
        fin.pendingSalary.amount,
    );
  });

  it("pays only vacation and pending salary on voluntary resignation (art. 159-2)", () => {
    const renuncia = calculateFiniquito({
      afcEmployerDeduction: 500_000,
      causal: "art-159-2",
      endDate: "2026-06-30",
      monthlyBaseSalary: 1_500_000,
      startDate: "2024-01-01",
      vacationDaysTaken: 30,
    });

    expect(renuncia.yearsOfService.eligible).toBe(false);
    expect(renuncia.yearsOfService.netAmount).toBe(0);
    expect(renuncia.yearsOfService.afcDeductionApplied).toBe(0);
    expect(renuncia.noticeIndemnity.eligible).toBe(false);
    expect(renuncia.noticeIndemnity.amount).toBe(0);
    expect(renuncia.totalFiniquito).toBe(renuncia.vacation.vacationPay);
  });
});
