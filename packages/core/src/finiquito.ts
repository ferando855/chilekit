// Motor de calculo de finiquito y vacaciones proporcionales segun el Codigo del Trabajo
// de Chile (arts. 67, 68, 69, 71, 73, 159, 160, 161, 162, 163 y 172).

import { assertIsoDate } from "./date.js";
import { roundTo } from "./number.js";
import {
  addCalendarDays,
  diffCalendarDays,
  type HolidayInput,
  toHolidayDateSet,
} from "./plazos.js";

export type TerminationCausal =
  | "art-159-1"
  | "art-159-2"
  | "art-159-4"
  | "art-160"
  | "art-161-1"
  | "art-161-2";

export interface TerminationCausalInfo {
  code: TerminationCausal;
  name: string;
  paysYearsOfService: boolean;
  paysNoticeIfOmitted: boolean;
  allowsAfcDeduction: boolean;
  legalBasis: string;
}

export const TERMINATION_CAUSALS: Record<TerminationCausal, TerminationCausalInfo> = {
  "art-159-1": {
    allowsAfcDeduction: false,
    code: "art-159-1",
    legalBasis: "Código del Trabajo, art. 159 N° 1",
    name: "Mutuo acuerdo de las partes",
    paysNoticeIfOmitted: false,
    paysYearsOfService: false,
  },
  "art-159-2": {
    allowsAfcDeduction: false,
    code: "art-159-2",
    legalBasis: "Código del Trabajo, art. 159 N° 2",
    name: "Renuncia del trabajador",
    paysNoticeIfOmitted: false,
    paysYearsOfService: false,
  },
  "art-159-4": {
    allowsAfcDeduction: false,
    code: "art-159-4",
    legalBasis: "Código del Trabajo, art. 159 N° 4",
    name: "Vencimiento del plazo convenido",
    paysNoticeIfOmitted: false,
    paysYearsOfService: false,
  },
  "art-160": {
    allowsAfcDeduction: false,
    code: "art-160",
    legalBasis: "Código del Trabajo, art. 160",
    name: "Causal imputable al trabajador (sin derecho a indemnización)",
    paysNoticeIfOmitted: false,
    paysYearsOfService: false,
  },
  "art-161-1": {
    allowsAfcDeduction: true,
    code: "art-161-1",
    legalBasis: "Código del Trabajo, art. 161 inc. 1°",
    name: "Necesidades de la empresa",
    paysNoticeIfOmitted: true,
    paysYearsOfService: true,
  },
  "art-161-2": {
    allowsAfcDeduction: false,
    code: "art-161-2",
    legalBasis: "Código del Trabajo, art. 161 inc. 2°",
    name: "Desahucio escrito del empleador",
    paysNoticeIfOmitted: true,
    paysYearsOfService: true,
  },
};

export const SEVERANCE_SALARY_CAP_UF = 90;
export const MAX_SEVERANCE_YEARS = 11;

export interface ServiceDuration {
  years: number;
  months: number;
  days: number;
  totalCalendarDays: number;
}

export interface ProportionalVacationInput {
  /** Fecha de inicio del contrato (YYYY-MM-DD). */
  startDate: string;
  /** Fecha de termino del contrato (YYYY-MM-DD). */
  endDate: string;
  /** Sueldo base mensual (art. 71 CT, dividido por 30 para valor diario). */
  monthlyBaseSalary: number;
  /** Dias habiles de vacaciones ya tomados durante el contrato (por defecto 0). */
  vacationDaysTaken?: number;
  /**
   * Zona extrema (Regiones de Magallanes, Aysen y Provincia de Palena):
   * 20 dias habiles de feriado anual en vez de 15 (art. 67 inc. 2° CT).
   */
  extremeZone?: boolean;
  /**
   * Años de cotizaciones previas con otros empleadores para feriado progresivo (art. 68 CT).
   * Otorga +1 dia habil cada 3 años sobre 10 años de servicio (requiere >= 3 años con empleador actual).
   */
  priorCotizedYears?: number;
  /** Feriados chilenos (fechas YYYY-MM-DD o Holiday[]) para proyectar dias corridos exactos. */
  holidays?: HolidayInput;
}

export interface ProportionalVacationResult {
  serviceDuration: ServiceDuration;
  annualBaseDays: number;
  progressiveExtraDays: number;
  annualEntitlementDays: number;
  accruedBusinessDays: number;
  vacationDaysTaken: number;
  pendingBusinessDays: number;
  wholeBusinessDays: number;
  fractionalBusinessDays: number;
  /** Sabados, domingos y feriados que caen al proyectar los dias habiles pendientes desde el dia siguiente al termino. */
  nonBusinessDaysIncluded: number;
  holidaysIncluded: string[];
  calendarDaysToPay: number;
  dailySalary: number;
  vacationPay: number;
  legalBasis: string[];
}

export interface FiniquitoInput extends ProportionalVacationInput {
  causal: TerminationCausal;
  /**
   * Ultima remuneracion mensual devengada para efectos de indemnizacion (art. 172 CT:
   * incluye sueldo base, gratificacion y asignaciones permanentes). Si se omite, usa `monthlyBaseSalary`.
   */
  lastMonthlyRemuneration?: number;
  /** Valor de la UF para aplicar el tope legal de 90 UF (art. 172 CT). Si se omite, no aplica tope UF. */
  uf?: number;
  /** Si el empleador dio aviso previo con al menos 30 dias de anticipacion (por defecto false). */
  noticeGiven?: boolean;
  /** Dias trabajados del ultimo mes aun no pagados (0-30, por defecto 0). */
  pendingSalaryDays?: number;
  /**
   * Aporte del empleador a la cuenta individual AFC (y su rentabilidad) a descontar
   * de la indemnizacion por años de servicio (solo art. 161 inc. 1°, Ley 19.728 art. 13).
   */
  afcEmployerDeduction?: number;
  /** Contratos vigentes anteriores al 14-08-1981 no tienen tope de 11 años (art. 7° transitorio CT). */
  noElevenYearCap?: boolean;
}

export interface FiniquitoResult {
  causal: TerminationCausalInfo;
  serviceDuration: ServiceDuration;
  remunerationUsedForSeverance: number;
  severanceCapApplied: boolean;
  yearsOfService: {
    eligible: boolean;
    computedYears: number;
    cappedYears: number;
    elevenYearCapApplied: boolean;
    roundedUpOverSixMonths: boolean;
    grossAmount: number;
    afcDeductionApplied: number;
    netAmount: number;
  };
  noticeIndemnity: {
    eligible: boolean;
    amount: number;
  };
  vacation: ProportionalVacationResult;
  pendingSalary: {
    days: number;
    amount: number;
  };
  totalFiniquito: number;
  legalBasis: string[];
  notes: string[];
}

/**
 * Calcula años, meses y dias calendario completos entre dos fechas ISO.
 */
export function calculateServiceDuration(startDate: string, endDate: string): ServiceDuration {
  const start = assertIsoDate(startDate);
  const end = assertIsoDate(endDate);
  const totalCalendarDays = diffCalendarDays(start, end);

  if (totalCalendarDays < 0) {
    throw new Error(`La fecha de termino (${end}) es anterior al inicio (${start}).`);
  }

  const [sYear, sMonth, sDay] = start.split("-").map(Number) as [number, number, number];
  const [eYear, eMonth, eDay] = end.split("-").map(Number) as [number, number, number];

  let years = eYear - sYear;
  let months = eMonth - sMonth;
  let days = eDay - sDay;

  if (days < 0) {
    months -= 1;
    const daysInPrevMonth = new Date(Date.UTC(eYear, eMonth - 1, 0)).getUTCDate();
    days += daysInPrevMonth;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  return { days, months, totalCalendarDays, years };
}

/**
 * Calcula feriado legal y proporcional pendiente (arts. 67, 68, 69 y 73 CT),
 * proyectando los dias habiles pendientes a dias corridos desde el dia siguiente al termino
 * (incluyendo sabados, domingos y feriados chilenos).
 */
export function calculateProportionalVacation(
  input: ProportionalVacationInput,
): ProportionalVacationResult {
  const start = assertIsoDate(input.startDate);
  const end = assertIsoDate(input.endDate);
  const monthlyBaseSalary = assertNonNegative(input.monthlyBaseSalary, "sueldo base mensual");
  const vacationDaysTaken = assertNonNegativeFloat(
    input.vacationDaysTaken ?? 0,
    "dias de vacaciones tomados",
  );
  const priorCotizedYears = assertNonNegativeFloat(
    input.priorCotizedYears ?? 0,
    "años cotizados previos",
  );

  const serviceDuration = calculateServiceDuration(start, end);
  const annualBaseDays = input.extremeZone ? 20 : 15;

  // Feriado progresivo (art. 68 CT): 10 años de cotizaciones + 1 dia cada 3 años adicionales,
  // con al menos 3 años continuos en el empleador actual (tope 10 años previos acreditables).
  const creditablePriorYears = Math.min(priorCotizedYears, 10);
  const totalCotizedYears = creditablePriorYears + serviceDuration.years;
  const progressiveExtraDays =
    serviceDuration.years >= 3 && totalCotizedYears >= 13
      ? Math.floor((totalCotizedYears - 10) / 3)
      : 0;
  const annualEntitlementDays = annualBaseDays + progressiveExtraDays;

  // Criterio de la Direccion del Trabajo: meses completos * (anual / 12) + dias restantes * (anual / 360).
  const totalCompleteMonths = serviceDuration.years * 12 + serviceDuration.months;
  const monthlyAccrual = annualEntitlementDays / 12;
  const accruedBusinessDays = roundTo(
    totalCompleteMonths * monthlyAccrual + (serviceDuration.days / 30) * monthlyAccrual,
    4,
  );
  const pendingBusinessDays = roundTo(Math.max(0, accruedBusinessDays - vacationDaysTaken), 4);
  const wholeBusinessDays = Math.floor(pendingBusinessDays);
  const fractionalBusinessDays = roundTo(pendingBusinessDays - wholeBusinessDays, 4);

  // Art. 69 CT: para el feriado legal el dia sabado siempre se considera inhabil.
  const holidaySet = toHolidayDateSet(input.holidays);
  let cursor = end;
  let remainingWhole = wholeBusinessDays;
  let calendarWholeDays = 0;
  const holidaysIncluded: string[] = [];

  while (remainingWhole > 0) {
    cursor = addCalendarDays(cursor, 1);
    calendarWholeDays += 1;
    const dayOfWeek = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = holidaySet.has(cursor);

    if (!isWeekend && isHoliday) {
      holidaysIncluded.push(cursor);
    }

    if (!isWeekend && !isHoliday) {
      remainingWhole -= 1;
    }
  }

  const nonBusinessDaysIncluded = calendarWholeDays - wholeBusinessDays;
  const calendarDaysToPay = roundTo(calendarWholeDays + fractionalBusinessDays, 4);
  const dailySalary = roundTo(monthlyBaseSalary / 30, 4);
  const vacationPay = Math.round((monthlyBaseSalary / 30) * calendarDaysToPay);

  const legalBasis = [
    input.extremeZone
      ? "Código del Trabajo, art. 67 inc. 2° (20 días hábiles zona extrema)"
      : "Código del Trabajo, art. 67 (15 días hábiles anuales)",
    "Código del Trabajo, art. 69 (sábado inhábil para cómputo de feriado)",
    "Código del Trabajo, art. 73 (indemnización de feriado proporcional)",
  ];

  if (progressiveExtraDays > 0) {
    legalBasis.push("Código del Trabajo, art. 68 (feriado progresivo)");
  }

  return {
    accruedBusinessDays,
    annualBaseDays,
    annualEntitlementDays,
    calendarDaysToPay,
    dailySalary,
    fractionalBusinessDays,
    holidaysIncluded,
    legalBasis,
    nonBusinessDaysIncluded,
    pendingBusinessDays,
    progressiveExtraDays,
    serviceDuration,
    vacationDaysTaken,
    vacationPay,
    wholeBusinessDays,
  };
}

/**
 * Calcula un finiquito laboral completo en Chile: indemnizacion por años de servicio
 * (con regla de fraccion > 6 meses, tope de 11 años y tope de 90 UF), aviso previo,
 * vacaciones proporcionales proyectadas en dias corridos, sueldo pendiente y descuento AFC.
 */
export function calculateFiniquito(input: FiniquitoInput): FiniquitoResult {
  const causal = TERMINATION_CAUSALS[input.causal];

  if (!causal) {
    throw new Error(`Causal de termino no reconocida: ${String(input.causal)}`);
  }

  const vacation = calculateProportionalVacation(input);
  const lastRemuneration = assertNonNegative(
    input.lastMonthlyRemuneration ?? input.monthlyBaseSalary,
    "ultima remuneracion mensual",
  );
  const pendingSalaryDays = assertNonNegativeFloat(
    input.pendingSalaryDays ?? 0,
    "dias de sueldo pendiente",
  );

  if (pendingSalaryDays > 31) {
    throw new Error(`dias de sueldo pendiente no puede exceder 31: ${pendingSalaryDays}`);
  }

  const afcDeductionRequested = assertNonNegative(
    input.afcEmployerDeduction ?? 0,
    "descuento aporte empleador AFC",
  );

  const notes: string[] = [];
  const legalBasis = [causal.legalBasis, ...vacation.legalBasis];

  // Tope 90 UF sobre la ultima remuneracion para indemnizaciones (art. 172 CT).
  let remunerationUsedForSeverance = lastRemuneration;
  let severanceCapApplied = false;

  if (input.uf !== undefined) {
    if (!Number.isFinite(input.uf) || input.uf <= 0) {
      throw new Error(`Valor UF invalido: ${input.uf}`);
    }
    const capClp = Math.round(SEVERANCE_SALARY_CAP_UF * input.uf);
    if (lastRemuneration > capClp) {
      remunerationUsedForSeverance = capClp;
      severanceCapApplied = true;
      notes.push(
        `Se aplicó el tope legal de ${SEVERANCE_SALARY_CAP_UF} UF (art. 172 CT) a la base de indemnización.`,
      );
    }
  }

  // Indemnizacion por años de servicio (art. 163 CT).
  const { years, months, days } = vacation.serviceDuration;
  const eligibleForYears = causal.paysYearsOfService && years >= 1;
  const roundedUpOverSixMonths = eligibleForYears && (months > 6 || (months === 6 && days > 0));
  const computedYears = eligibleForYears ? years + (roundedUpOverSixMonths ? 1 : 0) : 0;
  const elevenYearCapApplied =
    eligibleForYears && !input.noElevenYearCap && computedYears > MAX_SEVERANCE_YEARS;
  const cappedYears = elevenYearCapApplied ? MAX_SEVERANCE_YEARS : computedYears;
  const yearsGross = cappedYears * remunerationUsedForSeverance;
  const afcDeductionApplied =
    eligibleForYears && causal.allowsAfcDeduction ? Math.min(afcDeductionRequested, yearsGross) : 0;
  const yearsNet = yearsGross - afcDeductionApplied;

  if (eligibleForYears) {
    legalBasis.push("Código del Trabajo, arts. 163 y 172 (indemnización por años de servicio)");
  }

  if (roundedUpOverSixMonths) {
    notes.push("Fracción superior a 6 meses sumó 1 año adicional de servicio (art. 163 CT).");
  }

  if (elevenYearCapApplied) {
    notes.push(`Se aplicó el tope legal de ${MAX_SEVERANCE_YEARS} años (330 días, art. 163 CT).`);
  }

  if (afcDeductionApplied > 0) {
    legalBasis.push("Ley N° 19.728, art. 13 (imputación aporte empleador AFC)");
  }

  // Indemnizacion sustitutiva de aviso previo (art. 161 / 162 CT).
  const noticeEligible = causal.paysNoticeIfOmitted && !input.noticeGiven;
  const noticeAmount = noticeEligible ? remunerationUsedForSeverance : 0;

  if (noticeEligible) {
    legalBasis.push(
      "Código del Trabajo, art. 162 inc. 4° (indemnización sustitutiva de aviso previo)",
    );
  }

  // Sueldo pendiente del ultimo mes.
  const pendingSalaryAmount = Math.round((lastRemuneration / 30) * pendingSalaryDays);

  const totalFiniquito = yearsNet + noticeAmount + vacation.vacationPay + pendingSalaryAmount;

  return {
    causal,
    legalBasis: [...new Set(legalBasis)],
    notes,
    noticeIndemnity: {
      amount: noticeAmount,
      eligible: noticeEligible,
    },
    pendingSalary: {
      amount: pendingSalaryAmount,
      days: pendingSalaryDays,
    },
    remunerationUsedForSeverance,
    serviceDuration: vacation.serviceDuration,
    severanceCapApplied,
    totalFiniquito,
    vacation,
    yearsOfService: {
      afcDeductionApplied,
      cappedYears,
      computedYears,
      elevenYearCapApplied,
      eligible: eligibleForYears,
      grossAmount: yearsGross,
      netAmount: yearsNet,
      roundedUpOverSixMonths,
    },
  };
}

function assertNonNegative(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1e14) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return Math.round(value);
}

function assertNonNegativeFloat(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 10_000) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return value;
}
