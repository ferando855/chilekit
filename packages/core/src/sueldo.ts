// Motor de remuneraciones de Chile: liquidacion de sueldo liquido, Impuesto Unico de
// Segunda Categoria (SII, art. 43 N° 1 LIR), cotizaciones previsionales con topes en UF,
// Reforma Previsional (Ley N° 21.735), costo total empleador y resolucion inversa
// liquido -> bruto.

import { roundTo } from "./number.js";

export interface IuscBracket {
  bracket: number;
  fromUtm: number;
  toUtm: number | null;
  factor: number;
  deductionUtm: number;
}

/**
 * Tabla oficial del Impuesto Unico de Segunda Categoria en UTM (art. 43 N° 1 LIR, SII).
 * Es continua en cada frontera de tramo: `fromUtm * factor_i - deduction_i === fromUtm * factor_{i-1} - deduction_{i-1}`.
 */
export const IUSC_BRACKETS: readonly IuscBracket[] = [
  { bracket: 1, deductionUtm: 0, factor: 0, fromUtm: 0, toUtm: 13.5 },
  { bracket: 2, deductionUtm: 0.54, factor: 0.04, fromUtm: 13.5, toUtm: 30 },
  { bracket: 3, deductionUtm: 1.74, factor: 0.08, fromUtm: 30, toUtm: 50 },
  { bracket: 4, deductionUtm: 4.49, factor: 0.135, fromUtm: 50, toUtm: 70 },
  { bracket: 5, deductionUtm: 11.14, factor: 0.23, fromUtm: 70, toUtm: 90 },
  { bracket: 6, deductionUtm: 17.8, factor: 0.304, fromUtm: 90, toUtm: 120 },
  { bracket: 7, deductionUtm: 23.32, factor: 0.35, fromUtm: 120, toUtm: 310 },
  { bracket: 8, deductionUtm: 38.82, factor: 0.4, fromUtm: 310, toUtm: null },
] as const;

export const IUSC_LEGAL_BASIS = "Art. 43 N° 1 Ley sobre Impuesto a la Renta (DL N° 824)";

/**
 * Comisiones porcentuales vigentes de las AFP en Chile (Superintendencia de Pensiones, 2026),
 * adicionales a la cotizacion obligatoria del 10%.
 */
export const AFP_COMMISSIONS_2026 = {
  capital: 0.0144,
  cuprum: 0.0144,
  habitat: 0.0127,
  modelo: 0.0058,
  planvital: 0.0116,
  provida: 0.0145,
  uno: 0.0046,
} as const;

export type AfpName = keyof typeof AFP_COMMISSIONS_2026;

/**
 * Parametros laborales y previsionales vigentes en Chile (segundo semestre 2026).
 * Todos pueden sobrescribirse en cada llamada para simular otros años o escenarios.
 */
export const PAYROLL_DEFAULTS_2026 = {
  /** Tope imponible mensual AFC en UF (Superintendencia de Pensiones, 2026). */
  afcCapUf: 135.2,
  /** Aporte trabajador AFC contrato indefinido (0,6%). */
  afcEmployeeIndefiniteRate: 0.006,
  /** Aporte empleador AFC contrato plazo fijo (3,0%). */
  afcEmployerFixedTermRate: 0.03,
  /** Aporte empleador AFC contrato indefinido (2,4%). */
  afcEmployerIndefiniteRate: 0.024,
  /** Tope imponible mensual AFP, Salud y Ley 16.744 en UF (2026). */
  afpCapUf: 90.0,
  /** Cotizacion obligatoria cuenta individual AFP (10%). */
  afpMandatoryRate: 0.1,
  /** Tope mensual rebaja tributaria APV Regimen B en UF (50 UF/mes). */
  apvMonthlyTaxCapUf: 50,
  /**
   * Cotizacion adicional empleador Reforma Previsional Ley N° 21.735 vigente desde
   * agosto 2026: 3,5% (0,1% cuenta individual + 0,9% CRP + 2,5% SSP que integra el SIS).
   */
  employerPensionReformRate: 0.035,
  /** Factor anual tope gratificacion legal art. 50 CT (4,75 IMM / 12 mensual). */
  gratificationAnnualImmCap: 4.75,
  /** Porcentaje de gratificacion legal art. 50 CT (25%). */
  gratificationRate: 0.25,
  /** Cotizacion legal obligatoria de salud (7%). */
  healthLegalRate: 0.07,
  /** Ingreso Minimo Mensual vigente desde mayo 2026 (trabajadores 18 a 65 años). */
  minimumWage: 553_553,
  /** Cotizacion basica empleador Ley 16.744 de accidentes del trabajo y enfermedades profesionales. */
  mutualBaseRate: 0.0093,
} as const;

export interface ImpuestoUnicoResult {
  taxableIncomeClp: number;
  utmValue: number;
  taxableIncomeUtm: number;
  bracket: number;
  factor: number;
  deductionUtm: number;
  deductionClp: number;
  tax: number;
  marginalRate: number;
  effectiveRate: number;
  legalBasis: string;
}

export type HealthPlanInput =
  | { system: "fonasa" }
  | { system: "isapre" /** Plan pactado en UF mensuales. */; planUf: number };

export type ContractType = "indefinido" | "plazo-fijo";

export type GratificationMode = "legal-tope" | "legal-25" | "none" | { amount: number };

export interface SalaryCalculationInput {
  /** Sueldo base mensual bruto en pesos chilenos. */
  baseSalary: number;
  /** Valor de la UF en pesos chilenos. */
  uf: number;
  /** Valor de la UTM en pesos chilenos. */
  utm: number;
  /** AFP (nombre o comision personalizada entre 0 y 0.05). Por defecto "uno". */
  afp?: AfpName | { name?: string; commissionRate: number };
  /** Plan de salud (por defecto Fonasa 7%). */
  health?: HealthPlanInput;
  /** Tipo de contrato para AFC (por defecto "indefinido"). */
  contractType?: ContractType;
  /**
   * Gratificacion legal mensual:
   * - "legal-tope" (default): 25% del sueldo base con tope 4,75 IMM / 12 (art. 50 CT).
   * - "legal-25": 25% sin tope.
   * - "none": sin gratificacion.
   * - `{ amount }`: monto fijo imponible en pesos.
   */
  gratification?: GratificationMode;
  /** Haberes no imponibles (ej. colacion + movilizacion) en pesos chilenos. */
  nonTaxableAllowances?: number;
  /** Aporte mensual APV Regimen B en pesos (rebaja base tributable con tope 50 UF). */
  apv?: number;
  /** Sobrescritura opcional de parametros legales (para otros años o empresas con tasa mutual distinta). */
  overrides?: {
    minimumWage?: number;
    afpCapUf?: number;
    afcCapUf?: number;
    employerPensionReformRate?: number;
    mutualRate?: number;
  };
}

export interface SalaryCalculationResult {
  parameters: {
    uf: number;
    utm: number;
    afpName: string;
    afpCommissionRate: number;
    healthSystem: "fonasa" | "isapre";
    contractType: ContractType;
    afpCapClp: number;
    afcCapClp: number;
    minimumWage: number;
  };
  income: {
    baseSalary: number;
    gratification: number;
    grossTaxable: number;
    nonTaxableAllowances: number;
    totalGross: number;
  };
  deductions: {
    afpMandatory: number;
    afpCommission: number;
    afpTotal: number;
    healthLegal: number;
    healthAdditional: number;
    healthTotal: number;
    afcEmployee: number;
    apv: number;
    totalSocialSecurity: number;
    taxableBaseForTax: number;
    impuestoUnico: ImpuestoUnicoResult;
    totalDeductions: number;
  };
  netSalary: number;
  employerCost: {
    afcEmployer: number;
    pensionReform: number;
    mutual: number;
    totalEmployerContributions: number;
    totalEmployerCost: number;
    /** Razon entre el costo total para el empleador y el sueldo liquido recibido por el trabajador. */
    costToNetRatio: number;
  };
  capsApplied: {
    afpHealthCapped: boolean;
    afcCapped: boolean;
    gratificationCapped: boolean;
    apvTaxDeductionCapped: boolean;
  };
  legalBasis: string[];
}

export interface SolveGrossResult extends SalaryCalculationResult {
  targetNetSalary: number;
  /** Diferencia en pesos entre `netSalary` logrado y `targetNetSalary` (tipicamente 0 o +-1 por redondeo). */
  roundingDifference: number;
}

/**
 * Calcula el Impuesto Unico de Segunda Categoria mensual (SII) a partir de la renta
 * liquida imponible tributable en pesos y el valor de la UTM del mes.
 */
export function calculateImpuestoUnico(
  taxableIncomeClp: number,
  utmValue: number,
): ImpuestoUnicoResult {
  if (!Number.isFinite(taxableIncomeClp) || taxableIncomeClp < 0 || taxableIncomeClp > 1e14) {
    throw new Error(`Base tributable invalida: ${taxableIncomeClp}`);
  }

  if (!Number.isFinite(utmValue) || utmValue <= 0 || utmValue > 1e9) {
    throw new Error(`Valor de UTM invalido: ${utmValue}`);
  }

  const baseClp = Math.round(taxableIncomeClp);
  const taxableIncomeUtm = baseClp / utmValue;
  const selected =
    IUSC_BRACKETS.find((item) => item.toUtm === null || taxableIncomeUtm <= item.toUtm) ??
    (IUSC_BRACKETS[IUSC_BRACKETS.length - 1] as IuscBracket);

  const deductionClp = Math.round(selected.deductionUtm * utmValue);
  const tax =
    selected.factor === 0
      ? 0
      : Math.max(0, Math.round(baseClp * selected.factor - selected.deductionUtm * utmValue));

  return {
    bracket: selected.bracket,
    deductionClp,
    deductionUtm: selected.deductionUtm,
    effectiveRate: baseClp > 0 ? roundTo(tax / baseClp, 6) : 0,
    factor: selected.factor,
    legalBasis: IUSC_LEGAL_BASIS,
    marginalRate: selected.factor,
    tax,
    taxableIncomeClp: baseClp,
    taxableIncomeUtm: roundTo(taxableIncomeUtm, 4),
    utmValue,
  };
}

/**
 * Calcula la liquidacion mensual completa de un trabajador dependiente en Chile:
 * haberes, descuentos legales (AFP, Salud, AFC, APV, Impuesto Unico), sueldo liquido
 * y costo total empresa.
 */
export function calculateSalary(input: SalaryCalculationInput): SalaryCalculationResult {
  const baseSalary = assertNonNegative(input.baseSalary, "sueldo base");
  const uf = assertPositive(input.uf, "valor UF");
  const utm = assertPositive(input.utm, "valor UTM");
  const nonTaxableAllowances = assertNonNegative(
    input.nonTaxableAllowances ?? 0,
    "haberes no imponibles",
  );
  const apv = assertNonNegative(input.apv ?? 0, "APV");

  const minimumWage = assertPositive(
    input.overrides?.minimumWage ?? PAYROLL_DEFAULTS_2026.minimumWage,
    "ingreso minimo mensual",
  );
  const afpCapUf = assertPositive(
    input.overrides?.afpCapUf ?? PAYROLL_DEFAULTS_2026.afpCapUf,
    "tope imponible AFP",
  );
  const afcCapUf = assertPositive(
    input.overrides?.afcCapUf ?? PAYROLL_DEFAULTS_2026.afcCapUf,
    "tope imponible AFC",
  );
  const employerPensionReformRate = assertRate(
    input.overrides?.employerPensionReformRate ?? PAYROLL_DEFAULTS_2026.employerPensionReformRate,
    "tasa reforma previsional empleador",
  );
  const mutualRate = assertRate(
    input.overrides?.mutualRate ?? PAYROLL_DEFAULTS_2026.mutualBaseRate,
    "tasa mutual",
  );

  const contractType: ContractType = input.contractType ?? "indefinido";
  const { afpName, afpCommissionRate } = resolveAfp(input.afp);
  const health: HealthPlanInput = input.health ?? { system: "fonasa" };

  // 1. Gratificacion legal (art. 50 CT).
  const { gratification, gratificationCapped } = resolveGratification(
    baseSalary,
    input.gratification ?? "legal-tope",
    minimumWage,
  );
  const grossTaxable = baseSalary + gratification;
  const totalGross = grossTaxable + nonTaxableAllowances;

  // 2. Topes imponibles en pesos chilenos.
  const afpCapClp = Math.round(afpCapUf * uf);
  const afcCapClp = Math.round(afcCapUf * uf);
  const afpTaxableBase = Math.min(grossTaxable, afpCapClp);
  const afcTaxableBase = Math.min(grossTaxable, afcCapClp);

  // 3. Cotizaciones trabajador.
  const afpMandatory = Math.round(afpTaxableBase * PAYROLL_DEFAULTS_2026.afpMandatoryRate);
  const afpCommission = Math.round(afpTaxableBase * afpCommissionRate);
  const afpTotal = afpMandatory + afpCommission;

  const healthLegal = Math.round(afpTaxableBase * PAYROLL_DEFAULTS_2026.healthLegalRate);
  let healthTotal = healthLegal;
  let healthAdditional = 0;

  if (health.system === "isapre") {
    const planClp = Math.round(assertPositive(health.planUf, "plan Isapre en UF") * uf);
    healthTotal = Math.max(healthLegal, planClp);
    healthAdditional = Math.max(0, healthTotal - healthLegal);
  }

  const afcEmployee =
    contractType === "indefinido"
      ? Math.round(afcTaxableBase * PAYROLL_DEFAULTS_2026.afcEmployeeIndefiniteRate)
      : 0;

  // 4. Base tributable Impuesto Unico (art. 42 N° 1 LIR):
  // Solo la cotizacion obligatoria de salud (7% con tope 90 UF) es deducible de impuesto,
  // no el adicional pactado sobre el 7% en Isapre.
  const apvTaxCapClp = Math.round(PAYROLL_DEFAULTS_2026.apvMonthlyTaxCapUf * uf);
  const deductibleApv = Math.min(apv, apvTaxCapClp);
  const taxableBaseForTax = Math.max(
    0,
    grossTaxable - afpTotal - healthLegal - afcEmployee - deductibleApv,
  );
  const impuestoUnico = calculateImpuestoUnico(taxableBaseForTax, utm);

  const totalSocialSecurity = afpTotal + healthTotal + afcEmployee + apv;
  const totalDeductions = totalSocialSecurity + impuestoUnico.tax;
  const netSalary = totalGross - totalDeductions;

  // 5. Aportes de cargo exclusivo del empleador.
  const afcEmployerRate =
    contractType === "indefinido"
      ? PAYROLL_DEFAULTS_2026.afcEmployerIndefiniteRate
      : PAYROLL_DEFAULTS_2026.afcEmployerFixedTermRate;
  const afcEmployer = Math.round(afcTaxableBase * afcEmployerRate);
  const pensionReform = Math.round(afpTaxableBase * employerPensionReformRate);
  const mutual = Math.round(afpTaxableBase * mutualRate);
  const totalEmployerContributions = afcEmployer + pensionReform + mutual;
  const totalEmployerCost = totalGross + totalEmployerContributions;

  return {
    capsApplied: {
      afcCapped: grossTaxable > afcCapClp,
      afpHealthCapped: grossTaxable > afpCapClp,
      apvTaxDeductionCapped: apv > apvTaxCapClp,
      gratificationCapped,
    },
    deductions: {
      afcEmployee,
      afpCommission,
      afpMandatory,
      afpTotal,
      apv,
      healthAdditional,
      healthLegal,
      healthTotal,
      impuestoUnico,
      taxableBaseForTax,
      totalDeductions,
      totalSocialSecurity,
    },
    employerCost: {
      afcEmployer,
      costToNetRatio: netSalary > 0 ? roundTo(totalEmployerCost / netSalary, 4) : 0,
      mutual,
      pensionReform,
      totalEmployerContributions,
      totalEmployerCost,
    },
    income: {
      baseSalary,
      gratification,
      grossTaxable,
      nonTaxableAllowances,
      totalGross,
    },
    legalBasis: [
      "Código del Trabajo, arts. 41, 42 y 50 (remuneraciones y gratificación legal)",
      IUSC_LEGAL_BASIS,
      "DL N° 3.500 (AFP y topes imponibles)",
      "Ley N° 19.728 (Seguro de Cesantía AFC)",
      "Ley N° 21.735 (Reforma Previsional, aporte empleador gradual)",
      "Ley N° 16.744 (Seguro de Accidentes del Trabajo)",
    ],
    netSalary,
    parameters: {
      afcCapClp,
      afpCapClp,
      afpCommissionRate,
      afpName,
      contractType,
      healthSystem: health.system,
      minimumWage,
      uf,
      utm,
    },
  };
}

/**
 * Resuelve el sueldo base bruto necesario para lograr un sueldo liquido objetivo en Chile,
 * considerando gratificacion legal, topes en UF, Isapre y tramos progresivos del SII.
 */
export function solveGrossFromNet(
  targetNetSalary: number,
  options: Omit<SalaryCalculationInput, "baseSalary">,
): SolveGrossResult {
  const target = assertNonNegative(targetNetSalary, "sueldo liquido objetivo");

  let low = 0;
  let high = Math.max(100_000, Math.ceil(target * 2));

  // Amplia la cota superior si un plan Isapre alto o un tramo de 40% requiere mas bruto.
  while (calculateSalary({ ...options, baseSalary: high }).netSalary < target) {
    high *= 2;
    if (high > 1e13) {
      throw new Error(`No fue posible converger un sueldo bruto para liquido ${target}.`);
    }
  }

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const result = calculateSalary({ ...options, baseSalary: mid });

    if (result.netSalary < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  // Evalua la vecindad inmediata por posibles saltos de +-1 peso por redondeo discreto.
  let best = calculateSalary({ ...options, baseSalary: low });
  let bestDiff = Math.abs(best.netSalary - target);

  for (let candidate = Math.max(0, low - 2); candidate <= low + 2; candidate += 1) {
    const current = calculateSalary({ ...options, baseSalary: candidate });
    const diff = Math.abs(current.netSalary - target);

    if (
      diff < bestDiff ||
      (diff === bestDiff && current.netSalary >= target && best.netSalary < target)
    ) {
      best = current;
      bestDiff = diff;
    }
  }

  return {
    ...best,
    roundingDifference: best.netSalary - target,
    targetNetSalary: target,
  };
}

function resolveAfp(afp: SalaryCalculationInput["afp"]): {
  afpName: string;
  afpCommissionRate: number;
} {
  if (!afp) {
    return { afpCommissionRate: AFP_COMMISSIONS_2026.uno, afpName: "uno" };
  }

  if (typeof afp === "string") {
    const key = afp.trim().toLowerCase() as AfpName;

    if (!(key in AFP_COMMISSIONS_2026)) {
      throw new Error(
        `AFP desconocida: ${afp}. Opciones: ${Object.keys(AFP_COMMISSIONS_2026).join(", ")}`,
      );
    }

    return { afpCommissionRate: AFP_COMMISSIONS_2026[key], afpName: key };
  }

  return {
    afpCommissionRate: assertRate(afp.commissionRate, "comision AFP"),
    afpName: afp.name?.trim() || "personalizada",
  };
}

function resolveGratification(
  baseSalary: number,
  mode: GratificationMode,
  minimumWage: number,
): { gratification: number; gratificationCapped: boolean } {
  if (mode === "none") {
    return { gratification: 0, gratificationCapped: false };
  }

  if (typeof mode === "object") {
    return {
      gratification: assertNonNegative(mode.amount, "gratificacion"),
      gratificationCapped: false,
    };
  }

  const uncapped = Math.round(baseSalary * PAYROLL_DEFAULTS_2026.gratificationRate);

  if (mode === "legal-25") {
    return { gratification: uncapped, gratificationCapped: false };
  }

  const monthlyCap = Math.round(
    (PAYROLL_DEFAULTS_2026.gratificationAnnualImmCap * minimumWage) / 12,
  );

  return {
    gratification: Math.min(uncapped, monthlyCap),
    gratificationCapped: uncapped > monthlyCap,
  };
}

function assertNonNegative(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1e14) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return Math.round(value);
}

function assertPositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0 || value > 1e14) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return value;
}

function assertRate(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 0.5) {
    throw new Error(`${label} invalida: ${value}`);
  }

  return value;
}
