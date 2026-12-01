// Simulador de creditos en UF (sistema frances de cuota fija mensual en UF),
// habitual en creditos hipotecarios y financiamiento de largo plazo en Chile.

import { roundTo } from "./number.js";

export interface UfLoanInput {
  /** Capital solicitado en UF (ej. 3000). */
  principalUf: number;
  /** Tasa de interes anual nominal en porcentaje (ej. 4.8 para 4,8% anual). */
  annualRatePercent: number;
  /** Plazo en años (1 a 40). */
  years: number;
  /** Valor actual de la UF en pesos chilenos (opcional, para expresar dividendos en CLP). */
  ufValue?: number;
  /** Seguros mensuales adicionales en UF (desgravamen + incendio/sismo, por defecto 0). */
  monthlyInsuranceUf?: number;
  /** Incluye la tabla de amortizacion mes a mes (por defecto false para salidas compactas). */
  includeSchedule?: boolean;
  /** Inflacion anual estimada de la UF (%) para proyectar el dividendo en CLP (por defecto 3.5). */
  projectedAnnualUfInflationPercent?: number;
}

export interface UfLoanInstallment {
  month: number;
  paymentUf: number;
  principalUf: number;
  interestUf: number;
  insuranceUf: number;
  totalPaymentUf: number;
  remainingBalanceUf: number;
}

export interface UfLoanResult {
  principalUf: number;
  annualRatePercent: number;
  monthlyRate: number;
  effectiveAnnualRatePercent: number;
  years: number;
  months: number;
  /** Dividendo mensual base (capital + interes) en UF. */
  monthlyPaymentUf: number;
  /** Dividendo mensual total incluyendo seguros en UF. */
  totalMonthlyPaymentUf: number;
  totalInterestUf: number;
  totalInsuranceUf: number;
  totalPaidUf: number;
  /** Cuantas veces el capital original se paga en total (ej. 1.62). */
  totalToPrincipalRatio: number;
  /** Conversiones a pesos chilenos cuando se provee `ufValue`. */
  clp?: {
    ufValue: number;
    principalClp: number;
    monthlyPaymentClp: number;
    totalMonthlyPaymentClp: number;
    projectedAnnualUfInflationPercent: number;
    /** Dividendo mensual estimado en CLP al año 5, año 10 y ultimo año del credito. */
    projectedMonthlyClpByYear: Array<{
      year: number;
      estimatedUf: number;
      monthlyPaymentClp: number;
    }>;
  };
  schedule?: UfLoanInstallment[];
}

/**
 * Calcula dividendo mensual, intereses totales, tasa efectiva anual y tabla de amortizacion
 * de un credito en UF bajo el sistema frances (cuota fija en UF).
 */
export function calculateUfLoan(input: UfLoanInput): UfLoanResult {
  if (!Number.isFinite(input.principalUf) || input.principalUf <= 0 || input.principalUf > 1e8) {
    throw new Error(`Capital en UF invalido: ${input.principalUf}`);
  }

  if (
    !Number.isFinite(input.annualRatePercent) ||
    input.annualRatePercent < 0 ||
    input.annualRatePercent > 100
  ) {
    throw new Error(`Tasa anual invalida: ${input.annualRatePercent}`);
  }

  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 40) {
    throw new Error(`Plazo en años invalido: ${input.years}. Debe ser un entero entre 1 y 40.`);
  }

  const insuranceUf = input.monthlyInsuranceUf ?? 0;

  if (!Number.isFinite(insuranceUf) || insuranceUf < 0 || insuranceUf > 1_000) {
    throw new Error(`Seguro mensual en UF invalido: ${insuranceUf}`);
  }

  const months = input.years * 12;
  const monthlyRate = input.annualRatePercent / 100 / 12;
  const effectiveAnnualRatePercent = roundTo(((1 + monthlyRate) ** 12 - 1) * 100, 4);

  const rawMonthlyPayment =
    monthlyRate === 0
      ? input.principalUf / months
      : (input.principalUf * monthlyRate) / (1 - (1 + monthlyRate) ** -months);

  const monthlyPaymentUf = roundTo(rawMonthlyPayment, 4);
  const totalMonthlyPaymentUf = roundTo(rawMonthlyPayment + insuranceUf, 4);
  const totalInterestUf = roundTo(rawMonthlyPayment * months - input.principalUf, 4);
  const totalInsuranceUf = roundTo(insuranceUf * months, 4);
  const totalPaidUf = roundTo(rawMonthlyPayment * months + insuranceUf * months, 4);

  let schedule: UfLoanInstallment[] | undefined;

  if (input.includeSchedule) {
    schedule = [];
    let balance = input.principalUf;

    for (let month = 1; month <= months; month += 1) {
      const interest = balance * monthlyRate;
      const principal =
        month === months ? balance : Math.min(balance, rawMonthlyPayment - interest);
      const payment = principal + interest;
      balance = Math.max(0, balance - principal);

      schedule.push({
        insuranceUf: roundTo(insuranceUf, 4),
        interestUf: roundTo(interest, 4),
        month,
        paymentUf: roundTo(payment, 4),
        principalUf: roundTo(principal, 4),
        remainingBalanceUf: roundTo(balance, 4),
        totalPaymentUf: roundTo(payment + insuranceUf, 4),
      });
    }
  }

  let clp: UfLoanResult["clp"];

  if (input.ufValue !== undefined) {
    if (!Number.isFinite(input.ufValue) || input.ufValue <= 0) {
      throw new Error(`Valor UF invalido: ${input.ufValue}`);
    }

    const inflation = input.projectedAnnualUfInflationPercent ?? 3.5;

    if (!Number.isFinite(inflation) || inflation < -20 || inflation > 50) {
      throw new Error(`Inflacion anual proyectada invalida: ${inflation}`);
    }

    const ufValue = input.ufValue;
    const milestones = [...new Set([1, 5, 10, input.years].filter((year) => year <= input.years))];

    clp = {
      monthlyPaymentClp: Math.round(rawMonthlyPayment * ufValue),
      principalClp: Math.round(input.principalUf * ufValue),
      projectedAnnualUfInflationPercent: inflation,
      projectedMonthlyClpByYear: milestones.map((year) => {
        const estimatedUf = roundTo(ufValue * (1 + inflation / 100) ** (year - 1), 2);
        return {
          estimatedUf,
          monthlyPaymentClp: Math.round((rawMonthlyPayment + insuranceUf) * estimatedUf),
          year,
        };
      }),
      totalMonthlyPaymentClp: Math.round((rawMonthlyPayment + insuranceUf) * ufValue),
      ufValue,
    };
  }

  return {
    annualRatePercent: input.annualRatePercent,
    clp,
    effectiveAnnualRatePercent,
    monthlyPaymentUf,
    monthlyRate: roundTo(monthlyRate, 8),
    months,
    principalUf: input.principalUf,
    schedule,
    totalInsuranceUf,
    totalInterestUf,
    totalMonthlyPaymentUf,
    totalPaidUf,
    totalToPrincipalRatio: roundTo(totalPaidUf / input.principalUf, 4),
    years: input.years,
  };
}
