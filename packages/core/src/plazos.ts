// Motor puro de plazos legales chilenos (sin red).
// Modela los cuatro regimenes de computo habituales en Chile:
// - judicial (CPC art. 66): lunes a sabado, excluye domingos y feriados.
// - administrativo (Ley 19.880 art. 25): lunes a viernes, excluye sabados, domingos y feriados.
// - bancario (Ley General de Bancos): lunes a viernes, excluye feriados y el 31 de diciembre.
// - corridos (Codigo Civil arts. 48-50): dias calendario, con prorroga opcional si vence en inhabil.

import { assertIsoDate } from "./date.js";
import type { Holiday } from "./types.js";

export type LegalDeadlineProfile = "judicial" | "administrativo" | "bancario" | "corridos";

export interface LegalDeadlineProfileInfo {
  id: LegalDeadlineProfile;
  name: string;
  saturdayIsBusinessDay: boolean;
  includesBankHoliday: boolean;
  calendarDays: boolean;
  defaultExtendOnNonBusinessDay: boolean;
  legalBasis: string;
  description: string;
}

export const LEGAL_DEADLINE_PROFILES: Record<LegalDeadlineProfile, LegalDeadlineProfileInfo> = {
  administrativo: {
    calendarDays: false,
    defaultExtendOnNonBusinessDay: false,
    description: "Dias habiles de lunes a viernes, excluyendo sabados, domingos y feriados.",
    id: "administrativo",
    includesBankHoliday: false,
    legalBasis: "Ley N° 19.880, art. 25",
    name: "Plazo administrativo",
    saturdayIsBusinessDay: false,
  },
  bancario: {
    calendarDays: false,
    defaultExtendOnNonBusinessDay: false,
    description:
      "Dias habiles bancarios de lunes a viernes, excluyendo feriados nacionales y el 31 de diciembre.",
    id: "bancario",
    includesBankHoliday: true,
    legalBasis: "Ley General de Bancos (DFL N° 3, art. 38)",
    name: "Plazo bancario",
    saturdayIsBusinessDay: false,
  },
  corridos: {
    calendarDays: true,
    defaultExtendOnNonBusinessDay: true,
    description:
      "Dias calendario corridos (incluye fines de semana y feriados). Opcionalmente prorroga al siguiente dia habil si vence en dia inhabil.",
    id: "corridos",
    includesBankHoliday: false,
    legalBasis: "Código Civil, arts. 48–50",
    name: "Plazo de días corridos",
    saturdayIsBusinessDay: false,
  },
  judicial: {
    calendarDays: false,
    defaultExtendOnNonBusinessDay: false,
    description: "Dias utiles de lunes a sabado, excluyendo unicamente domingos y feriados.",
    id: "judicial",
    includesBankHoliday: false,
    legalBasis: "Código de Procedimiento Civil, art. 66",
    name: "Plazo judicial",
    saturdayIsBusinessDay: true,
  },
};

export type HolidayInput = readonly (string | Holiday)[] | ReadonlySet<string>;

export interface LegalDeadlineOptions {
  profile: LegalDeadlineProfile;
  /** Feriados a considerar (fechas ISO YYYY-MM-DD o registros Holiday). */
  holidays?: HolidayInput;
  /**
   * Solo aplica a `corridos`: si el vencimiento cae en dia inhabil (sabado, domingo o feriado),
   * prorroga al siguiente dia habil. Por defecto true.
   */
  extendIfNonBusinessDay?: boolean;
}

export interface LegalDeadlineResult {
  from: string;
  days: number;
  profile: LegalDeadlineProfile;
  legalBasis: string;
  dueDate: string;
  /** Fecha sin prorroga (igual a `dueDate` salvo en `corridos` cuando se prorroga). */
  rawDueDate: string;
  extendedFromNonBusinessDay: boolean;
  calendarDays: number;
  holidaysSkipped: string[];
}

export interface LegalDaysCountResult {
  from: string;
  to: string;
  profile: LegalDeadlineProfile;
  legalBasis: string;
  days: number;
  calendarDays: number;
  holidaysExcluded: string[];
}

export const MAX_LEGAL_DEADLINE_DAYS = 1_000;
export const MAX_LEGAL_RANGE_DAYS = 3 * 366;

/**
 * Convierte una lista o Set de fechas ISO / Holiday en un Set normalizado de fechas YYYY-MM-DD.
 */
export function toHolidayDateSet(holidays?: HolidayInput): Set<string> {
  const result = new Set<string>();

  if (!holidays) {
    return result;
  }

  for (const item of holidays) {
    const date = typeof item === "string" ? item : item.date;
    result.add(assertIsoDate(date));
  }

  return result;
}

/**
 * Indica si una fecha es habil segun el perfil legal chileno y el conjunto de feriados.
 */
export function isLegalBusinessDay(
  date: string,
  profile: LegalDeadlineProfile,
  holidays?: HolidayInput,
): boolean {
  const isoDate = assertIsoDate(date);
  const info = LEGAL_DEADLINE_PROFILES[profile];
  const holidaySet = toHolidayDateSet(holidays);
  const day = utcDayOfWeek(isoDate);

  if (day === 0) {
    return false;
  }

  if (day === 6 && !info.saturdayIsBusinessDay) {
    return false;
  }

  if (info.includesBankHoliday && isoDate.endsWith("-12-31")) {
    return false;
  }

  return !holidaySet.has(isoDate);
}

/**
 * Calcula la fecha de vencimiento de un plazo legal chileno sumando `days` a `from`
 * (sin contar `from`, siguiendo la regla general de computo).
 */
export function addLegalDeadline(
  from: string,
  days: number,
  options: LegalDeadlineOptions,
): LegalDeadlineResult {
  const start = assertIsoDate(from);

  if (!Number.isInteger(days) || days < 1 || days > MAX_LEGAL_DEADLINE_DAYS) {
    throw new Error(`days debe ser un entero entre 1 y ${MAX_LEGAL_DEADLINE_DAYS}.`);
  }

  const info = LEGAL_DEADLINE_PROFILES[options.profile];
  const holidaySet = toHolidayDateSet(options.holidays);

  if (info.calendarDays) {
    const rawDueDate = addCalendarDays(start, days);
    const shouldExtend = options.extendIfNonBusinessDay ?? info.defaultExtendOnNonBusinessDay;
    let dueDate = rawDueDate;
    const holidaysSkipped: string[] = [];

    if (shouldExtend) {
      while (!isLegalBusinessDay(dueDate, "administrativo", holidaySet)) {
        if (holidaySet.has(dueDate) && utcDayOfWeek(dueDate) !== 0 && utcDayOfWeek(dueDate) !== 6) {
          holidaysSkipped.push(dueDate);
        }
        dueDate = addCalendarDays(dueDate, 1);
      }
    }

    return {
      calendarDays: diffCalendarDays(start, dueDate),
      days,
      dueDate,
      extendedFromNonBusinessDay: dueDate !== rawDueDate,
      from: start,
      holidaysSkipped,
      legalBasis: info.legalBasis,
      profile: options.profile,
      rawDueDate,
    };
  }

  let current = start;
  let remaining = days;
  const holidaysSkipped: string[] = [];

  while (remaining > 0) {
    current = addCalendarDays(current, 1);
    const day = utcDayOfWeek(current);
    const isWeekend = day === 0 || (day === 6 && !info.saturdayIsBusinessDay);
    const isBankDec31 = info.includesBankHoliday && current.endsWith("-12-31");
    const isHoliday = holidaySet.has(current) || isBankDec31;

    if (!isWeekend && isHoliday) {
      holidaysSkipped.push(current);
    }

    if (!isWeekend && !isHoliday) {
      remaining -= 1;
    }
  }

  return {
    calendarDays: diffCalendarDays(start, current),
    days,
    dueDate: current,
    extendedFromNonBusinessDay: false,
    from: start,
    holidaysSkipped,
    legalBasis: info.legalBasis,
    profile: options.profile,
    rawDueDate: current,
  };
}

/**
 * Cuenta dias dentro de `(from, to]` segun un perfil legal chileno.
 */
export function countLegalDays(
  from: string,
  to: string,
  options: LegalDeadlineOptions,
): LegalDaysCountResult {
  const start = assertIsoDate(from);
  const end = assertIsoDate(to);
  const span = diffCalendarDays(start, end);

  if (span < 0) {
    throw new Error(`La fecha final (${end}) es anterior a la inicial (${start}).`);
  }

  if (span > MAX_LEGAL_RANGE_DAYS) {
    throw new Error(`El rango maximo es de ${MAX_LEGAL_RANGE_DAYS} dias.`);
  }

  const info = LEGAL_DEADLINE_PROFILES[options.profile];

  if (info.calendarDays) {
    return {
      calendarDays: span,
      days: span,
      from: start,
      holidaysExcluded: [],
      legalBasis: info.legalBasis,
      profile: options.profile,
      to: end,
    };
  }

  const holidaySet = toHolidayDateSet(options.holidays);
  const holidaysExcluded: string[] = [];
  let count = 0;

  for (let offset = 1; offset <= span; offset += 1) {
    const current = addCalendarDays(start, offset);
    const day = utcDayOfWeek(current);
    const isWeekend = day === 0 || (day === 6 && !info.saturdayIsBusinessDay);
    const isBankDec31 = info.includesBankHoliday && current.endsWith("-12-31");
    const isHoliday = holidaySet.has(current) || isBankDec31;

    if (!isWeekend && isHoliday) {
      holidaysExcluded.push(current);
    }

    if (!isWeekend && !isHoliday) {
      count += 1;
    }
  }

  return {
    calendarDays: span,
    days: count,
    from: start,
    holidaysExcluded,
    legalBasis: info.legalBasis,
    profile: options.profile,
    to: end,
  };
}

export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${assertIsoDate(date)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

export function diffCalendarDays(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${assertIsoDate(to)}T00:00:00Z`) -
      Date.parse(`${assertIsoDate(from)}T00:00:00Z`)) /
      86_400_000,
  );
}

function utcDayOfWeek(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}
