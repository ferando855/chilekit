// Calculo de IVA en Chile (19%, Decreto Ley N° 825) y totales de documentos tributarios
// (facturas y boletas afectas/exentas) con redondeo en pesos enteros.

export const CHILE_IVA_RATE = 0.19;
export const IVA_LEGAL_BASIS = "Decreto Ley N° 825 (Ley sobre Impuesto a las Ventas y Servicios)";

export interface IvaOptions {
  /** Tasa de IVA (por defecto 0.19). */
  rate?: number;
}

export interface IvaCalculation {
  mode: "from-net" | "from-total";
  net: number;
  iva: number;
  total: number;
  rate: number;
  legalBasis: string;
}

export interface InvoiceLineItem {
  description?: string;
  quantity: number;
  /** Precio unitario neto (si `unitPriceIncludesIva` es falso) o bruto. */
  unitPrice: number;
  /** Si el item es exento de IVA (por defecto afecto). */
  exempt?: boolean;
  /** Indica si `unitPrice` ya incluye IVA (solo aplica a items afectos). */
  unitPriceIncludesIva?: boolean;
}

export interface InvoiceTotals {
  netTaxable: number;
  netExempt: number;
  iva: number;
  total: number;
  rate: number;
  itemCount: number;
  legalBasis: string;
}

/**
 * Calcula IVA (19%) y total bruto a partir de un monto neto en pesos chilenos.
 */
export function calculateIvaFromNet(netAmount: number, options: IvaOptions = {}): IvaCalculation {
  const rate = resolveIvaRate(options.rate);
  const net = assertPesoAmount(netAmount, "monto neto");
  const iva = Math.round(net * rate);

  return {
    iva,
    legalBasis: IVA_LEGAL_BASIS,
    mode: "from-net",
    net,
    rate,
    total: net + iva,
  };
}

/**
 * Desglosa monto neto e IVA (19%) a partir de un total bruto con IVA incluido.
 * Mantiene siempre la identidad exacta `net + iva === total`.
 */
export function calculateIvaFromTotal(
  totalAmount: number,
  options: IvaOptions = {},
): IvaCalculation {
  const rate = resolveIvaRate(options.rate);
  const total = assertPesoAmount(totalAmount, "monto total");
  const net = Math.round(total / (1 + rate));
  const iva = total - net;

  return {
    iva,
    legalBasis: IVA_LEGAL_BASIS,
    mode: "from-total",
    net,
    rate,
    total,
  };
}

/**
 * Suma lineas afectas y exentas de una factura o boleta en pesos enteros (criterio SII:
 * el IVA se calcula sobre el neto afecto agregado del documento).
 */
export function calculateInvoiceTotals(
  items: readonly InvoiceLineItem[],
  options: IvaOptions = {},
): InvoiceTotals {
  const rate = resolveIvaRate(options.rate);
  let netTaxableExact = 0;
  let netExemptExact = 0;

  for (const item of items) {
    if (!Number.isFinite(item.quantity) || item.quantity < 0) {
      throw new Error(`Cantidad invalida en linea de documento: ${item.quantity}`);
    }

    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      throw new Error(`Precio unitario invalido en linea de documento: ${item.unitPrice}`);
    }

    const lineAmount = item.quantity * item.unitPrice;

    if (item.exempt) {
      netExemptExact += lineAmount;
    } else if (item.unitPriceIncludesIva) {
      netTaxableExact += lineAmount / (1 + rate);
    } else {
      netTaxableExact += lineAmount;
    }
  }

  const netTaxable = Math.round(netTaxableExact);
  const netExempt = Math.round(netExemptExact);
  const iva = Math.round(netTaxable * rate);

  return {
    itemCount: items.length,
    iva,
    legalBasis: IVA_LEGAL_BASIS,
    netExempt,
    netTaxable,
    rate,
    total: netTaxable + netExempt + iva,
  };
}

function resolveIvaRate(rate: number | undefined): number {
  const resolved = rate ?? CHILE_IVA_RATE;

  if (!Number.isFinite(resolved) || resolved < 0 || resolved > 1) {
    throw new Error(`Tasa de IVA invalida: ${resolved}`);
  }

  return resolved;
}

function assertPesoAmount(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1e14) {
    throw new Error(`${label} invalido: ${value}`);
  }

  return Math.round(value);
}
