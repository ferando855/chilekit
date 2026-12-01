import { describe, expect, it } from "vitest";

import {
  addLegalDeadline,
  countLegalDays,
  isLegalBusinessDay,
  LEGAL_DEADLINE_PROFILES,
} from "../src/index.js";

const HOLIDAYS_2026 = [
  "2026-01-01",
  "2026-04-03",
  "2026-04-04",
  "2026-05-01",
  "2026-05-21",
  "2026-09-18",
  "2026-09-19",
  "2026-10-12",
  "2026-12-25",
];

describe("plazos legales chilenos", () => {
  it("distinguishes judicial (Mon-Sat), administrativo (Mon-Fri), and bancario (Dec 31)", () => {
    // Sabado 2026-05-02 es habil en judicial (CPC art. 66), inhabil en administrativo (Ley 19.880).
    expect(isLegalBusinessDay("2026-05-02", "judicial", HOLIDAYS_2026)).toBe(true);
    expect(isLegalBusinessDay("2026-05-02", "administrativo", HOLIDAYS_2026)).toBe(false);
    // Viernes 2026-05-01 es feriado en todos los perfiles.
    expect(isLegalBusinessDay("2026-05-01", "judicial", HOLIDAYS_2026)).toBe(false);
    // Jueves 2026-12-31 es feriado bancario solo en perfil bancario.
    expect(isLegalBusinessDay("2026-12-31", "bancario", HOLIDAYS_2026)).toBe(false);
    expect(isLegalBusinessDay("2026-12-31", "administrativo", HOLIDAYS_2026)).toBe(true);
  });

  it("computes judicial vs administrativo deadlines across Fiestas Patrias", () => {
    // 2026-09-17 es jueves; 18 (vie) y 19 (sab) son feriados; 20 es domingo.
    const admin = addLegalDeadline("2026-09-17", 5, {
      holidays: HOLIDAYS_2026,
      profile: "administrativo",
    });
    // Lun 21, Mar 22, Mie 23, Jue 24, Vie 25
    expect(admin.dueDate).toBe("2026-09-25");
    expect(admin.holidaysSkipped).toEqual(["2026-09-18"]);
    expect(admin.legalBasis).toBe(LEGAL_DEADLINE_PROFILES.administrativo.legalBasis);

    const judicial = addLegalDeadline("2026-09-17", 6, {
      holidays: HOLIDAYS_2026,
      profile: "judicial",
    });
    // Lun 21, Mar 22, Mie 23, Jue 24, Vie 25, Sab 26
    expect(judicial.dueDate).toBe("2026-09-26");
    // En judicial, sabado 19 tambien es feriado saltado porque sabado normalmente es habil.
    expect(judicial.holidaysSkipped).toEqual(["2026-09-18", "2026-09-19"]);
  });

  it("extends calendar-day deadlines (corridos) when falling on weekend or holiday", () => {
    // 2026-09-10 + 8 dias corridos = 2026-09-18 (viernes feriado) -> prorroga al lunes 2026-09-21.
    const extended = addLegalDeadline("2026-09-10", 8, {
      holidays: HOLIDAYS_2026,
      profile: "corridos",
    });
    expect(extended.rawDueDate).toBe("2026-09-18");
    expect(extended.dueDate).toBe("2026-09-21");
    expect(extended.extendedFromNonBusinessDay).toBe(true);
    expect(extended.holidaysSkipped).toEqual(["2026-09-18"]);

    const strict = addLegalDeadline("2026-09-10", 8, {
      extendIfNonBusinessDay: false,
      holidays: HOLIDAYS_2026,
      profile: "corridos",
    });
    expect(strict.dueDate).toBe("2026-09-18");
    expect(strict.extendedFromNonBusinessDay).toBe(false);
  });

  it("satisfies round-trip invariant between addLegalDeadline and countLegalDays", () => {
    for (const profile of ["judicial", "administrativo", "bancario"] as const) {
      for (const days of [1, 5, 10, 20, 45]) {
        const added = addLegalDeadline("2026-09-10", days, { holidays: HOLIDAYS_2026, profile });
        const counted = countLegalDays("2026-09-10", added.dueDate, {
          holidays: HOLIDAYS_2026,
          profile,
        });

        expect(counted.days).toBe(days);
      }
    }
  });
});
