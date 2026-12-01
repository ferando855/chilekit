# @chilekit/core

Librería estándar **sin dependencias ni red** de reglas de negocio, cálculos laborales/tributarios y utilidades de Chile ([ChileKit](https://github.com/ferando855/chilekit)). Tree-shakeable, 100% TypeScript estricto y verificada con tests de invariantes.

```bash
pnpm add @chilekit/core
```

## Módulos

- **Boletas de honorarios (Ley N° 21.133):** `calculateHonorariosFromGross`, `calculateHonorariosFromNet`, `compareHonorariosYears`, `getHonorariosRetentionRate` (escala 2019–2028+, con redondeo exacto en pesos enteros).
- **Remuneraciones, Impuesto Único y Costo Empleador:** `calculateSalary`, `solveGrossFromNet` (resolución inversa líquido → bruto), `calculateImpuestoUnico` (tabla SII art. 43 N° 1 LIR en UTM), `AFP_COMMISSIONS_2026`, `PAYROLL_DEFAULTS_2026` (incluye topes en UF y gradualidad de la Reforma Previsional Ley N° 21.735).
- **Finiquito y vacaciones proporcionales (Código del Trabajo):** `calculateFiniquito`, `calculateProportionalVacation`, `calculateServiceDuration` (proyección exacta a días corridos saltando sábados/domingos/feriados, zona extrema 20 días, feriado progresivo, fracción > 6 meses, tope 11 años y 90 UF, descuento AFC).
- **Plazos legales chilenos:** `addLegalDeadline`, `countLegalDays`, `isLegalBusinessDay` con perfiles `judicial` (CPC art. 66), `administrativo` (Ley 19.880 art. 25), `bancario` (31 dic) y `corridos` (prórroga automática en día inhábil).
- **IVA y documentos tributarios (DL N° 825):** `calculateIvaFromNet`, `calculateIvaFromTotal`, `calculateInvoiceTotals` (líneas afectas y exentas).
- **Créditos en UF:** `calculateUfLoan` (sistema francés, dividendo en UF/CLP, tasa efectiva, proyección de inflación UF y tabla de amortización).
- **RUT, montos en palabras, hora oficial y saneamiento:** `validateRut`, `formatRut`, `amountToWords`, `parseChileanNumber`, `getChileTime`, `getTimeChanges`, `todayInChile`, `sanitizeText`, `sanitizeUrl`.

## Ejemplo rápido

```ts
import {
  calculateFiniquito,
  calculateHonorariosFromNet,
  solveGrossFromNet,
} from "@chilekit/core";

// ¿Por cuánto emitir una boleta en 2026 para recibir $1.200.000 líquidos?
const boleta = calculateHonorariosFromNet(1_200_000, { year: 2026 });
// { gross: 1415929, retention: 215929, net: 1200000, ratePercent: 15.25, exactMatch: true }

// ¿Qué sueldo bruto ofrecer para $2.000.000 líquidos y cuánto cuesta a la empresa?
const sueldo = solveGrossFromNet(2_000_000, {
  afp: "modelo",
  uf: 39_500,
  utm: 71_721,
});
// sueldo.income.baseSalary, sueldo.employerCost.totalEmployerCost

// Finiquito con vacaciones proporcionales proyectadas a días corridos
const finiquito = calculateFiniquito({
  causal: "art-161-1",
  startDate: "2023-03-01",
  endDate: "2026-09-10",
  monthlyBaseSalary: 1_500_000,
  uf: 39_500,
  holidays: ["2026-09-18", "2026-09-19"],
});
```
