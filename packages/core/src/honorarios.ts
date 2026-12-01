// Calculo de boletas de honorarios en Chile segun la escala gradual de retencion
// establecida por la Ley N° 21.133 (SII).

import { currentYearInChile } from "./date.js";

/**
 * Porcentajes legales de retencion por año segun la Ley N° 21.133.
 * Desde 2028 en adelante la tasa queda fija en 17%.
 */
export const HONORARIOS_RETENTION_SCHEDULE = {
  2019: 0.1,
  2020: 0.1075,
  2021: 0.115,
  2022: 0.1225,
  2023: 0.13,
  2024: 0.1375,
  2025: 0.145,
  2026: 0.1525,
  2027: 0.16,
  2028: 0.17,
} as const;

export const HONORARIOS_LEGAL_BASIS = "Ley N° 21.133 (art. 74 N° 2 LIR)";

export interface HonorariosOptions {
  /** Año tributario de emision de la boleta (por defecto, año actual en Chile). */
  year?: number;
  /** Tasa de retencion personalizada entre 0 y 1 (ej. 0.1525). Sobrescribe `year`. */
  rate?: number;
}

export interface HonorariosResult {
  mode: "from-gross" | "from-net";
  year: number;
  rate: number;
  ratePercent: number;
  gross: number;
  retention: number;
  net: number;
  /**
   * En modo "from-net", indica si emitir por `gross` entrega exactamente el `net` pedido
   * tras el redondeo en pesos enteros del SII.
   */
  exactMatch: boolean;
  /** Diferencia en pesos entre `net` efectivo y el liquido objetivo (0 si exactMatch). */
  roundingDifference: number;
  legalBasis: string;
}

/**
 * Devuelve la tasa legal de retencion de boletas de honorarios (0..1) para un año dado.
 */
export function getHonorariosRetentionRate(year: number): number {
  if (!Number.isInteger(year) || year < 1974 || year > 2200) {
    throw new Error(`Año fuera de rango para retencion de honorarios: ${year}`);
  }

  if (year <= 2019) {
    return HONORARIOS_RETENTION_SCHEDULE[2019];
  }

  if (year >= 2028) {
    return HONORARIOS_RETENTION_SCHEDULE[2028];
  }

  return HONORARIOS_RETENTION_SCHEDULE[year as keyof typeof HONORARIOS_RETENTION_SCHEDULE];
}

/**
 * Calcula retencion y monto liquido a partir del monto bruto pactado en la boleta.
 * Mantiene la identidad exacta en pesos enteros: `gross === net + retention`.
 */
export function calculateHonorariosFromGross(
  grossAmount: number,
  options: HonorariosOptions = {},
): HonorariosResult {
  const gross = assertNonNegativePesoAmount(grossAmount, "monto bruto");
  const { year, rate } = resolveRate(options);
  const retention = Math.round(gross * rate);
  const net = gross - retention;

  return {
    exactMatch: true,
    gross,
    legalBasis: HONORARIOS_LEGAL_BASIS,
    mode: "from-gross",
    net,
    rate,
    ratePercent: Number((rate * 100).toFixed(4)),
    retention,
    roundingDifference: 0,
    year,
  };
}

/**
 * Calcula el monto bruto por el que se debe emitir la boleta para recibir un monto liquido.
 * Busca el entero exacto en pesos tal que `gross - round(gross * rate) === targetNet`.
 */
export function calculateHonorariosFromNet(
  netAmount: number,
  options: HonorariosOptions = {},
): HonorariosResult {
  const targetNet = assertNonNegativePesoAmount(netAmount, "monto liquido");
  const { year, rate } = resolveRate(options);

  if (targetNet === 0) {
    return {
      exactMatch: true,
      gross: 0,
      legalBasis: HONORARIOS_LEGAL_BASIS,
      mode: "from-net",
      net: 0,
      rate,
      ratePercent: Number((rate * 100).toFixed(4)),
      retention: 0,
      roundingDifference: 0,
      year,
    };
  }

  const estimate = Math.round(targetNet / (1 - rate));
  let bestGross = estimate;
  let bestDiff = Number.POSITIVE_INFINITY;

  // El redondeo del SII es discreto en pesos: probamos vecinos inmediatos del estimado
  // para garantizar que al emitir por `gross` el liquido coincida al peso cuando existe solucion.
  for (let delta = -3; delta <= 3; delta += 1) {
    const candidate = Math.max(0, estimate + delta);
    const candidateNet = candidate - Math.round(candidate * rate);
    const diff = Math.abs(candidateNet - targetNet);

    if (
      diff < bestDiff ||
      (diff === bestDiff && candidateNet >= targetNet && candidate < bestGross)
    ) {
      bestDiff = diff;
      bestGross = candidate;
    }
  }

  const retention = Math.round(bestGross * rate);
  const net = bestGross - retention;

  return {
    exactMatch: net === targetNet,
    gross: bestGross,
    legalBasis: HONORARIOS_LEGAL_BASIS,
    mode: "from-net",
    net,
    rate,
    ratePercent: Number((rate * 100).toFixed(4)),
    retention,
    roundingDifference: net - targetNet,
    year,
  };
}

/**
 * Compara el impacto de la escala gradual de retencion (por defecto 2025-2028)
 * para un mismo monto bruto o liquido objetivo.
 */
export function compareHonorariosYears(
  amount: number,
  mode: "from-gross" | "from-net" = "from-net",
  years: readonly number[] = [2025, 2026, 2027, 2028],
): HonorariosResult[] {
  return years.map((year) =>
    mode === "from-gross"
      ? calculateHonorariosFromGross(amount, { year })
      : calculateHonorariosFromNet(amount, { year }),
  );
}

function resolveRate(options: HonorariosOptions): { year: number; rate: number } {
  const year = options.year ?? currentYearInChile();

  if (options.rate !== undefined) {
    if (!Number.isFinite(options.rate) || options.rate < 0 || options.rate >= 1) {
      throw new Error(`Tasa de retencion invalida: ${options.rate}. Debe estar entre 0 y 1.`);
    }

    return { rate: options.rate, year };
  }

  return { rate: getHonorariosRetentionRate(year), year };
}

function assertNonNegativePesoAmount(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1e14) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return Math.round(value);
}
