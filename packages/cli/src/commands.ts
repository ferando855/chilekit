import {
  AFP_COMMISSIONS_2026,
  type AfpName,
  addCalendarDays,
  addLegalDeadline,
  amountToWords,
  assertIsoDate,
  CHILE_TIME_ZONES,
  type ContractType,
  calculateFiniquito,
  calculateHonorariosFromGross,
  calculateHonorariosFromNet,
  calculateIvaFromNet,
  calculateIvaFromTotal,
  calculateSalary,
  calculateUfLoan,
  compareHonorariosYears,
  currentYearInChile,
  type GratificationMode,
  getTimeChanges,
  LEGAL_DEADLINE_PROFILES,
  type LegalDeadlineProfile,
  parseChileanNumber,
  solveGrossFromNet,
  TERMINATION_CAUSALS,
  type TerminationCausal,
  todayInChile,
  validateRut,
  WORD_CURRENCIES,
  type WordCurrency,
} from "@chilekit/core";
import { startMcpServer } from "@chilekit/mcp";
import {
  addBusinessDays,
  adjustByUf,
  convertCurrency,
  countBusinessDays,
  findCommuneInfo,
  fuzzySearchCommunes,
  getCommuneMetadata,
  getHoliday,
  getHolidays,
  getIndicator,
  getLatestIndicators,
  getLaw,
  getLawArticle,
  getNextHoliday,
  getSourceManifest,
  getTimeFor,
  INDICATOR_CODES,
  listCommunesByRegion,
  listRegions,
  resolveCurrencyUnit,
  searchCommunes,
  searchLaws,
  searchOpenDatasets,
  searchSources,
  sourceManifests,
  VERSION,
} from "@chilekit/sources";
import { Command, InvalidArgumentError } from "commander";

import { printJson, printRows } from "./output.js";

interface GlobalOptions {
  json?: boolean;
}

interface JsonCommandOptions {
  json?: boolean;
}

interface LocationOptions {
  region?: string;
  comuna?: string;
  bancario?: boolean;
}

function toHolidayOptions(options: LocationOptions) {
  return { bank: options.bancario, commune: options.comuna, region: options.region };
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name("chilekit")
    .description("CLI y MCP open-source para consultar datos publicos chilenos.")
    .version(VERSION)
    .option("--json", "emite salida JSON para agentes y scripts")
    .showHelpAfterError("(usa --help para ver ejemplos)")
    .showSuggestionAfterError();

  program
    .command("feriados")
    .description("Lista feriados chilenos de un año.")
    .argument("[year]", "año a consultar", parseInteger("año", 1900, 2200), currentYearInChile())
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--live", "consulta la fuente remota cuando este disponible")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--bancario", "incluye el 31 de diciembre (sin atencion bancaria)")
    .action(
      async (year: number, options: JsonCommandOptions & LocationOptions & { live?: boolean }) => {
        const output = getOutputOptions(program, options);
        const holidays = await getHolidays(year, {
          ...toHolidayOptions(options),
          live: options.live,
        });

        if (output.json) {
          printJson({ holidays, source: "feriados", year });
          return;
        }

        printRows(
          ["fecha", "nombre", "tipo", "irrenunciable"],
          holidays.map((holiday) => [
            holiday.date,
            holiday.appliesTo ? `${holiday.name} (${holiday.appliesTo})` : holiday.name,
            holiday.type,
            holiday.inalienable ? "si" : "no",
          ]),
        );
      },
    );

  program
    .command("feriado")
    .description("Indica si una fecha ISO es feriado en Chile.")
    .argument("[date]", "fecha YYYY-MM-DD", parseIsoDate, todayInChile())
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--live", "consulta la fuente remota cuando este disponible")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--bancario", "incluye el 31 de diciembre (sin atencion bancaria)")
    .action(
      async (date: string, options: JsonCommandOptions & LocationOptions & { live?: boolean }) => {
        const output = getOutputOptions(program, options);
        const holiday = await getHoliday(date, {
          ...toHolidayOptions(options),
          live: options.live,
        });

        if (output.json) {
          printJson({ date, holiday: holiday ?? null, isHoliday: Boolean(holiday) });
          return;
        }

        if (!holiday) {
          process.stdout.write(`${date} no es feriado registrado.\n`);
          return;
        }

        process.stdout.write(
          `${holiday.date}: ${holiday.name} (${holiday.type}${holiday.inalienable ? ", irrenunciable" : ""})\n`,
        );
      },
    );

  program
    .command("proximo-feriado")
    .description("Muestra el proximo feriado desde una fecha (por defecto hoy).")
    .argument("[date]", "fecha YYYY-MM-DD", parseIsoDate, todayInChile())
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--bancario", "incluye el 31 de diciembre (sin atencion bancaria)")
    .action(async (date: string, options: JsonCommandOptions & LocationOptions) => {
      const output = getOutputOptions(program, options);
      const next = await getNextHoliday(date, toHolidayOptions(options));

      if (output.json) {
        printJson(next);
        return;
      }

      process.stdout.write(
        `${next.holiday.date}: ${next.holiday.name} (en ${next.daysUntil} ${next.daysUntil === 1 ? "dia" : "dias"})\n`,
      );
    });

  program
    .command("habiles")
    .description(
      "Cuenta dias habiles entre dos fechas: desde el dia siguiente a <desde> hasta <hasta>.",
    )
    .argument("<desde>", "fecha YYYY-MM-DD", parseIsoDate)
    .argument("<hasta>", "fecha YYYY-MM-DD", parseIsoDate)
    .option("--sabado-habil", "cuenta los sabados como dias habiles")
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--bancario", "incluye el 31 de diciembre (sin atencion bancaria)")
    .action(
      async (
        from: string,
        to: string,
        options: JsonCommandOptions & LocationOptions & { sabadoHabil?: boolean },
      ) => {
        const output = getOutputOptions(program, options);
        const result = await countBusinessDays(from, to, {
          ...toHolidayOptions(options),
          saturdayIsBusinessDay: options.sabadoHabil,
        });

        if (output.json) {
          printJson(result);
          return;
        }

        process.stdout.write(`${result.businessDays} dias habiles entre ${from} y ${to}.\n`);
        printHolidayList("Feriados excluidos", result.holidaysExcluded);
      },
    );

  program
    .command("sumar-habiles")
    .description("Suma dias habiles a una fecha (sin contar la fecha inicial).")
    .argument("<fecha>", "fecha YYYY-MM-DD", parseIsoDate)
    .argument("<dias>", "dias habiles a sumar (1-1000)", parseInteger("dias", 1, 1000))
    .option("--sabado-habil", "cuenta los sabados como dias habiles")
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--bancario", "incluye el 31 de diciembre (sin atencion bancaria)")
    .action(
      async (
        from: string,
        days: number,
        options: JsonCommandOptions & LocationOptions & { sabadoHabil?: boolean },
      ) => {
        const output = getOutputOptions(program, options);
        const result = await addBusinessDays(from, days, {
          ...toHolidayOptions(options),
          saturdayIsBusinessDay: options.sabadoHabil,
        });

        if (output.json) {
          printJson(result);
          return;
        }

        process.stdout.write(`${from} + ${days} dias habiles = ${result.date}\n`);
        printHolidayList("Feriados saltados", result.holidaysSkipped);
      },
    );

  program
    .command("indicador")
    .description(`Consulta un indicador economico: ${INDICATOR_CODES.join(", ")}.`)
    .argument("<codigo>", "codigo del indicador, por ejemplo uf, dolar o utm")
    .argument("[date]", "fecha YYYY-MM-DD o 'hoy' (por defecto, ultimo valor publicado)")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(async (code: string, date: string | undefined, options: JsonCommandOptions) => {
      await printIndicator(program, code, date, options);
    });

  for (const code of ["uf", "dolar", "utm"] as const) {
    program
      .command(code)
      .description(
        `Consulta ${code === "uf" ? "la UF" : code === "dolar" ? "el dolar observado" : "la UTM"} desde mindicador.cl.`,
      )
      .argument("[date]", "fecha YYYY-MM-DD o 'hoy' (por defecto, ultimo valor publicado)")
      .option("--json", "emite salida JSON para agentes y scripts")
      .action(async (date: string | undefined, options: JsonCommandOptions) => {
        await printIndicator(program, code, date, options);
      });
  }

  program
    .command("convertir")
    .description("Convierte montos entre pesos, UF, UTM, dolar y euro.")
    .argument("<monto>", "monto, por ejemplo 3,5 o 1.500.000", parseAmount)
    .argument("<de>", "unidad de origen: clp, uf, utm, dolar o euro")
    .argument("[a]", "unidad de destino", "clp")
    .option("--fecha <fecha>", "fecha del valor YYYY-MM-DD (por defecto hoy)", parseIsoDate)
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (
        amount: number,
        from: string,
        to: string,
        options: JsonCommandOptions & { fecha?: string },
      ) => {
        const output = getOutputOptions(program, options);
        const result = await convertCurrency(
          amount,
          resolveCurrencyUnit(from),
          resolveCurrencyUnit(to),
          { date: options.fecha },
        );

        if (output.json) {
          printJson(result);
          return;
        }

        process.stdout.write(
          `${formatAmount(result.amount, result.from)} = ${formatAmount(result.result, result.to)} (${result.date})\n`,
        );

        for (const rate of result.rates) {
          const note = rate.date === rate.requestedDate ? "" : ` (ultimo publicado, ${rate.date})`;
          process.stdout.write(
            `  1 ${rate.code.toUpperCase()} = $${formatNumber(rate.value)}${note}\n`,
          );
        }
      },
    );

  program
    .command("reajustar")
    .description("Reajusta un monto en pesos segun la variacion de la UF entre dos fechas.")
    .argument("<monto>", "monto en pesos, por ejemplo 1.000.000", parseAmount)
    .argument("<desde>", "fecha original YYYY-MM-DD", parseIsoDate)
    .argument("[hasta]", "fecha de reajuste YYYY-MM-DD (por defecto hoy)", parseIsoDate)
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (amount: number, from: string, to: string | undefined, options: JsonCommandOptions) => {
        const output = getOutputOptions(program, options);
        const result = await adjustByUf(amount, from, to);

        if (output.json) {
          printJson(result);
          return;
        }

        process.stdout.write(
          `${formatAmount(result.amount, "clp")} de ${result.from} = ${formatAmount(result.result, "clp")} al ${result.to} (${result.variationPercent >= 0 ? "+" : ""}${formatNumber(result.variationPercent)}%)\n`,
        );
        process.stdout.write(
          `  UF ${result.from}: $${formatNumber(result.ufFrom.value)} · UF ${result.to}: $${formatNumber(result.ufTo.value)}\n`,
        );
      },
    );

  program
    .command("indicadores")
    .description("Ultimo valor de todos los indicadores economicos.")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(async (options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const indicators = await getLatestIndicators();

      if (output.json) {
        printJson({ indicators });
        return;
      }

      printRows(
        ["codigo", "nombre", "valor", "unidad", "fecha"],
        indicators.map((item) => [item.code, item.name, item.value, item.unit, item.date]),
      );
    });

  program
    .command("hora")
    .description("Hora oficial actual en Chile y el proximo cambio de hora.")
    .option("--region <region>", "region, para usar su huso horario")
    .option("--comuna <comuna>", "comuna, para usar su huso horario (ej. Isla de Pascua)")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((options: JsonCommandOptions & { region?: string; comuna?: string }) => {
      const output = getOutputOptions(program, options);
      const time = getTimeFor({ commune: options.comuna, region: options.region });

      if (output.json) {
        printJson(time);
        return;
      }

      process.stdout.write(
        `${time.localDateTime.replace("T", " ")} (UTC${time.utcOffset}) · ${time.name}\n`,
      );
      process.stdout.write(
        time.nextChange
          ? `Proximo cambio: ${describeTimeChange(time.nextChange)}\n`
          : "Este huso no tiene cambios de hora programados.\n",
      );
    });

  program
    .command("cambio-hora")
    .description("Cambios de hora del año en cada huso horario de Chile.")
    .argument("[year]", "año a consultar", parseInteger("año", 1970, 2200), currentYearInChile())
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((year: number, options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const changes = getTimeChanges(year);

      if (output.json) {
        printJson({ changes, year });
        return;
      }

      printRows(
        ["huso", "cambio", "utc"],
        changes.map((change) => [
          CHILE_TIME_ZONES[change.zone].name,
          describeTimeChange(change),
          `${change.offsetBefore} -> ${change.offsetAfter}`,
        ]),
      );
      process.stdout.write("Magallanes mantiene UTC-3 todo el año.\n");
    });

  program
    .command("en-palabras")
    .description("Escribe un monto en palabras para contratos, pagares y escritos.")
    .argument("<monto>", "monto, por ejemplo 1.500.000 o 3,5", parseAmount)
    .argument("[unidad]", `unidad: ${Object.keys(WORD_CURRENCIES).join(", ")}`, "clp")
    .option("--mayusculas", "devuelve el texto en mayusculas")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      (amount: number, unit: string, options: JsonCommandOptions & { mayusculas?: boolean }) => {
        const output = getOutputOptions(program, options);
        const result = amountToWords(amount, parseWordCurrency(unit));
        const final = options.mayusculas
          ? {
              ...result,
              legal: result.legal.toLocaleUpperCase("es-CL"),
              words: result.words.toLocaleUpperCase("es-CL"),
            }
          : result;

        if (output.json) {
          printJson(final);
          return;
        }

        process.stdout.write(`${final.legal}\n`);
      },
    );

  program
    .command("rut")
    .description(
      "Valida formato y digito verificador de un RUT, localmente y sin consultar identidad.",
    )
    .argument("<rut>", "RUT con o sin puntos y guion")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((rut: string, options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const result = validateRut(rut);

      if (output.json) {
        printJson(result);
        return;
      }

      process.stdout.write(
        result.valid ? `${result.formatted} es valido.\n` : `RUT invalido: ${rut}\n`,
      );
    });

  program
    .command("regiones")
    .description("Lista regiones de Chile.")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const regions = listRegions();

      if (output.json) {
        printJson({ regions });
        return;
      }

      printRows(
        ["id", "nombre", "abreviacion", "iso"],
        regions.map((region) => [region.id, region.name, region.abbreviation, region.isoCode]),
      );
    });

  program
    .command("comunas")
    .description("Lista comunas por region.")
    .requiredOption("-r, --region <region>", "region por nombre, codigo o abreviacion")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((options: JsonCommandOptions & { region: string }) => {
      const output = getOutputOptions(program, options);
      const communes = listCommunesByRegion(options.region);

      if (output.json) {
        printJson({ communes, region: options.region });
        return;
      }

      printRows(
        ["comuna", "provincia", "region"],
        communes.map((commune) => [commune.name, commune.provinceName, commune.regionName]),
      );
    });

  program
    .command("comuna")
    .description(
      "Busca informacion territorial y metadata de una comuna (acepta typos, alias como 'stgo' o codigo CUT).",
    )
    .argument("<name>", "nombre, alias o codigo CUT de la comuna")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((name: string, options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const exact = findCommuneInfo(name);
      const metadata = exact ? getCommuneMetadata(exact.id) : getCommuneMetadata(name);
      const commune = exact ?? metadata ?? null;
      const fuzzyMatches = commune ? [] : fuzzySearchCommunes(name, { limit: 10 });
      const candidates = commune
        ? []
        : searchCommunes(name).length > 0
          ? searchCommunes(name)
          : fuzzyMatches.map((item) => item.commune);

      if (output.json) {
        printJson({
          candidates,
          commune,
          metadata: metadata ?? null,
          query: name,
        });
        return;
      }

      if (!commune && candidates.length > 0) {
        process.stdout.write(`"${name}" es ambiguo o tiene varias coincidencias:\n`);
        printRows(
          ["comuna", "provincia", "region"],
          candidates.map((item) => [item.name, item.provinceName, item.regionName]),
        );
        return;
      }

      if (!commune) {
        process.stdout.write(`No encontre comuna para "${name}".\n`);
        return;
      }

      printRows(
        ["comuna", "provincia", "region", "cut", "iso", "huso", "vacaciones"],
        [
          [
            commune.name,
            commune.provinceName,
            commune.regionName,
            metadata?.cut ?? commune.id,
            metadata?.regionIsoCode ?? "",
            metadata?.timeZone ?? "",
            metadata ? `${metadata.annualVacationDays} días hábiles` : "",
          ],
        ],
      );
    });

  program
    .command("datasets")
    .description("Busca datasets en datos.gob.cl.")
    .argument("<query>", "termino de busqueda")
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--rows <rows>", "cantidad de resultados (1-20)", parseInteger("rows", 1, 20), 5)
    .action(async (query: string, options: JsonCommandOptions & { rows: number }) => {
      const output = getOutputOptions(program, options);
      const datasets = await searchOpenDatasets(query, { rows: options.rows });

      if (output.json) {
        printJson({ datasets, query });
        return;
      }

      printRows(
        ["titulo", "organizacion", "licencia", "url"],
        datasets.map((dataset) => [
          dataset.title,
          dataset.organization ?? "",
          dataset.license ?? "",
          dataset.url,
        ]),
      );
    });

  program
    .command("search")
    .description("Busca fuentes ChileKit por texto.")
    .argument("<query>", "termino de busqueda")
    .option("--json", "emite salida JSON para agentes y scripts")
    .option("--limit <limit>", "cantidad de resultados (1-50)", parseInteger("limit", 1, 50), 10)
    .action((query: string, options: JsonCommandOptions & { limit: number }) => {
      const output = getOutputOptions(program, options);
      const sources = searchSources(query, { limit: options.limit });

      if (output.json) {
        printJson({ query, sources });
        return;
      }

      printRows(
        ["id", "nombre", "categoria", "estado", "oficial"],
        sources.map((source) => [
          source.id,
          source.name,
          source.category,
          source.status,
          source.official ? "si" : "no",
        ]),
      );
    });

  program
    .command("sources")
    .description("Lista fuentes registradas.")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);

      if (output.json) {
        printJson({ sources: sourceManifests });
        return;
      }

      printRows(
        ["id", "nombre", "categoria", "estado"],
        sourceManifests.map((source) => [source.id, source.name, source.category, source.status]),
      );
    });

  program
    .command("source")
    .description("Muestra el manifiesto de una fuente.")
    .argument("<id>", "id de fuente")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((id: string, options: JsonCommandOptions) => {
      const output = getOutputOptions(program, options);
      const source = getSourceManifest(id);

      if (!source) {
        throw new Error(`Fuente no encontrada: ${id}`);
      }

      if (output.json) {
        printJson({ source });
        return;
      }

      printRows(
        ["campo", "valor"],
        [
          ["id", source.id],
          ["nombre", source.name],
          ["categoria", source.category],
          ["oficial", source.official ? "si" : "no"],
          ["auth", source.auth],
          ["formatos", source.formats.join(", ")],
          ["frescura", source.freshness],
          ["estado", source.status],
          ["docs", source.docsUrl ?? ""],
        ],
      );
    });

  program
    .command("honorarios")
    .description("Calcula boleta de honorarios (bruto, retencion y liquido, Ley 21.133).")
    .argument("<monto>", "monto en pesos chilenos", parseAmount)
    .option(
      "--desde <modo>",
      "bruto o liquido",
      parseChoice("desde", ["bruto", "liquido"]),
      "bruto",
    )
    .option(
      "--anio <anio>",
      "año tributario (por defecto año actual en Chile)",
      parseInteger("anio", 1974, 2200),
      currentYearInChile(),
    )
    .option("--comparar", "compara la retencion entre 2025 y 2028")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      (
        amount: number,
        options: JsonCommandOptions & {
          anio: number;
          comparar?: boolean;
          desde: "bruto" | "liquido";
        },
      ) => {
        const output = getOutputOptions(program, options);
        const mode = options.desde === "liquido" ? "from-net" : "from-gross";

        if (options.comparar) {
          const comparison = compareHonorariosYears(amount, mode);

          if (output.json) {
            printJson({ comparison, mode });
            return;
          }

          printRows(
            ["año", "tasa", "bruto", "retencion", "liquido"],
            comparison.map((row) => [
              row.year,
              `${formatNumber(row.ratePercent)}%`,
              formatAmount(row.gross, "clp"),
              formatAmount(row.retention, "clp"),
              formatAmount(row.net, "clp"),
            ]),
          );
          return;
        }

        const result =
          mode === "from-net"
            ? calculateHonorariosFromNet(amount, { year: options.anio })
            : calculateHonorariosFromGross(amount, { year: options.anio });

        if (output.json) {
          printJson(result);
          return;
        }

        printRows(
          ["concepto", "valor"],
          [
            ["Año / Tasa", `${result.year} (${formatNumber(result.ratePercent)}%)`],
            ["Monto bruto (emitir)", formatAmount(result.gross, "clp")],
            ["Retención SII", formatAmount(result.retention, "clp")],
            ["Monto líquido (recibir)", formatAmount(result.net, "clp")],
            ["Base legal", result.legalBasis],
          ],
        );
      },
    );

  program
    .command("iva")
    .description("Calcula IVA (19%, DL 825) desde neto o desde total bruto.")
    .argument("<monto>", "monto en pesos chilenos", parseAmount)
    .option("--desde <modo>", "neto o total", parseChoice("desde", ["neto", "total"]), "neto")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action((amount: number, options: JsonCommandOptions & { desde: "neto" | "total" }) => {
      const output = getOutputOptions(program, options);
      const result =
        options.desde === "total" ? calculateIvaFromTotal(amount) : calculateIvaFromNet(amount);

      if (output.json) {
        printJson(result);
        return;
      }

      printRows(
        ["concepto", "valor"],
        [
          ["Neto", formatAmount(result.net, "clp")],
          ["IVA (19%)", formatAmount(result.iva, "clp")],
          ["Total bruto", formatAmount(result.total, "clp")],
        ],
      );
    });

  program
    .command("sueldo")
    .description(
      "Calcula liquidacion de sueldo liquido, Impuesto Unico (SII) y costo total empleador.",
    )
    .argument("<monto>", "sueldo base bruto o liquido objetivo en CLP", parseAmount)
    .option(
      "--desde <modo>",
      "bruto o liquido",
      parseChoice("desde", ["bruto", "liquido"]),
      "bruto",
    )
    .option(
      "--afp <afp>",
      `AFP (${Object.keys(AFP_COMMISSIONS_2026).join(", ")})`,
      parseChoice("afp", Object.keys(AFP_COMMISSIONS_2026) as AfpName[]),
      "uno",
    )
    .option("--isapre <uf>", "plan pactado Isapre en UF (si se omite, Fonasa 7%)", parseAmount)
    .option(
      "--contrato <tipo>",
      "indefinido o plazo-fijo",
      parseChoice("contrato", ["indefinido", "plazo-fijo"] as ContractType[]),
      "indefinido",
    )
    .option(
      "--gratificacion <modo>",
      "tope (4,75 IMM/12), 25 o ninguna",
      parseChoice("gratificacion", ["tope", "25", "ninguna"]),
      "tope",
    )
    .option("--no-imponible <clp>", "colacion y movilizacion en CLP", parseAmount, 0)
    .option("--apv <clp>", "APV Regimen B mensual en CLP", parseAmount, 0)
    .option("--uf <uf>", "valor UF en CLP (si se omite, consulta mindicador.cl)", parseAmount)
    .option("--utm <utm>", "valor UTM en CLP (si se omite, consulta mindicador.cl)", parseAmount)
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (
        amount: number,
        options: JsonCommandOptions & {
          afp: AfpName;
          apv: number;
          contrato: ContractType;
          desde: "bruto" | "liquido";
          gratificacion: "tope" | "25" | "ninguna";
          isapre?: number;
          noImponible: number;
          uf?: number;
          utm?: number;
        },
      ) => {
        const output = getOutputOptions(program, options);
        const [uf, utm] = await Promise.all([
          options.uf ?? getIndicator("uf").then((item) => item.value),
          options.utm ?? getIndicator("utm").then((item) => item.value),
        ]);
        const gratification: GratificationMode =
          options.gratificacion === "tope"
            ? "legal-tope"
            : options.gratificacion === "25"
              ? "legal-25"
              : "none";
        const shared = {
          afp: options.afp,
          apv: options.apv,
          contractType: options.contrato,
          gratification,
          health:
            options.isapre !== undefined
              ? ({ planUf: options.isapre, system: "isapre" } as const)
              : ({ system: "fonasa" } as const),
          nonTaxableAllowances: options.noImponible,
          uf,
          utm,
        };
        const result =
          options.desde === "liquido"
            ? solveGrossFromNet(amount, shared)
            : calculateSalary({ ...shared, baseSalary: amount });

        if (output.json) {
          printJson(result);
          return;
        }

        printRows(
          ["concepto", "monto"],
          [
            ["Sueldo base bruto", formatAmount(result.income.baseSalary, "clp")],
            ["Gratificación legal", formatAmount(result.income.gratification, "clp")],
            ["Total imponible", formatAmount(result.income.grossTaxable, "clp")],
            [
              `AFP (${result.parameters.afpName})`,
              `-${formatAmount(result.deductions.afpTotal, "clp")}`,
            ],
            [
              `Salud (${result.parameters.healthSystem})`,
              `-${formatAmount(result.deductions.healthTotal, "clp")}`,
            ],
            ["AFC trabajador", `-${formatAmount(result.deductions.afcEmployee, "clp")}`],
            [
              `Impuesto Único (tramo ${result.deductions.impuestoUnico.bracket})`,
              `-${formatAmount(result.deductions.impuestoUnico.tax, "clp")}`,
            ],
            ["Sueldo líquido", formatAmount(result.netSalary, "clp")],
            ["Costo total empleador", formatAmount(result.employerCost.totalEmployerCost, "clp")],
          ],
        );
      },
    );

  program
    .command("finiquito")
    .description("Calcula finiquito laboral e indemnizacion de vacaciones proporcionales.")
    .argument("<inicio>", "fecha inicio contrato YYYY-MM-DD", parseIsoDate)
    .argument("<termino>", "fecha termino contrato YYYY-MM-DD", parseIsoDate)
    .argument("<sueldo>", "sueldo base mensual en CLP", parseAmount)
    .option(
      "--causal <codigo>",
      `causal (${Object.keys(TERMINATION_CAUSALS).join(", ")})`,
      parseChoice("causal", Object.keys(TERMINATION_CAUSALS) as TerminationCausal[]),
      "art-161-1",
    )
    .option(
      "--ultima-remuneracion <clp>",
      "remuneracion art. 172 CT para indemnizaciones",
      parseAmount,
    )
    .option("--vacaciones-tomadas <dias>", "dias habiles de vacaciones ya tomados", parseAmount, 0)
    .option("--zona-extrema", "20 dias habiles anuales (Magallanes, Aysen, Palena)")
    .option(
      "--anios-previos <anios>",
      "años cotizados previos para feriado progresivo",
      parseAmount,
      0,
    )
    .option("--uf <uf>", "valor UF para tope legal de 90 UF (art. 172 CT)", parseAmount)
    .option("--aviso-previo", "indica que se dio aviso previo con 30 dias")
    .option(
      "--dias-pendientes <dias>",
      "dias del ultimo mes pendientes de pago (0-31)",
      parseAmount,
      0,
    )
    .option(
      "--descuento-afc <clp>",
      "aporte empleador AFC a descontar (solo art. 161-1)",
      parseAmount,
      0,
    )
    .option("--region <region>", "region para incluir feriados regionales al proyectar vacaciones")
    .option("--comuna <comuna>", "comuna para incluir feriados locales al proyectar vacaciones")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (
        startDate: string,
        endDate: string,
        monthlyBaseSalary: number,
        options: JsonCommandOptions &
          LocationOptions & {
            aniosPrevios: number;
            avisoPrevio?: boolean;
            causal: TerminationCausal;
            descuentoAfc: number;
            diasPendientes: number;
            uf?: number;
            ultimaRemuneracion?: number;
            vacacionesTomadas: number;
            zonaExtrema?: boolean;
          },
      ) => {
        const output = getOutputOptions(program, options);
        const startYear = Number(endDate.slice(0, 4));
        const endYear = Number(addCalendarDays(endDate, 120).slice(0, 4));
        const holidays = await loadHolidayRange(startYear, endYear, toHolidayOptions(options));
        const communeMeta = options.comuna ? getCommuneMetadata(options.comuna) : undefined;
        const extremeZone = options.zonaExtrema ?? communeMeta?.isExtremeZoneVacation ?? false;
        const result = calculateFiniquito({
          afcEmployerDeduction: options.descuentoAfc,
          causal: options.causal,
          endDate,
          extremeZone,
          holidays,
          lastMonthlyRemuneration: options.ultimaRemuneracion,
          monthlyBaseSalary,
          noticeGiven: options.avisoPrevio,
          pendingSalaryDays: options.diasPendientes,
          priorCotizedYears: options.aniosPrevios,
          startDate,
          uf: options.uf,
          vacationDaysTaken: options.vacacionesTomadas,
        });

        if (output.json) {
          printJson(result);
          return;
        }

        printRows(
          ["concepto", "valor"],
          [
            ["Causal", `${result.causal.code} (${result.causal.name})`],
            [
              "Antigüedad",
              `${result.serviceDuration.years}a ${result.serviceDuration.months}m ${result.serviceDuration.days}d`,
            ],
            [
              `Años de servicio (${result.yearsOfService.cappedYears})`,
              formatAmount(result.yearsOfService.netAmount, "clp"),
            ],
            ["Aviso previo", formatAmount(result.noticeIndemnity.amount, "clp")],
            [
              `Vacaciones (${result.vacation.pendingBusinessDays} hábiles -> ${result.vacation.calendarDaysToPay} corridos)`,
              formatAmount(result.vacation.vacationPay, "clp"),
            ],
            ["Sueldo pendiente", formatAmount(result.pendingSalary.amount, "clp")],
            ["TOTAL FINIQUITO", formatAmount(result.totalFiniquito, "clp")],
          ],
        );
      },
    );

  program
    .command("plazo")
    .description(
      "Calcula el vencimiento de un plazo legal chileno (judicial, administrativo, bancario o corridos).",
    )
    .argument("<fecha>", "fecha inicial YYYY-MM-DD", parseIsoDate)
    .argument("<dias>", "dias del plazo (1-1000)", parseInteger("dias", 1, 1000))
    .option(
      "--tipo <perfil>",
      `perfil (${Object.keys(LEGAL_DEADLINE_PROFILES).join(", ")})`,
      parseChoice("tipo", Object.keys(LEGAL_DEADLINE_PROFILES) as LegalDeadlineProfile[]),
      "administrativo",
    )
    .option("--sin-prorroga", "en plazos corridos, no prorroga si vence en dia inhabil")
    .option("--region <region>", "incluye feriados regionales de esta region")
    .option("--comuna <comuna>", "incluye feriados regionales y comunales de esta comuna")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (
        from: string,
        days: number,
        options: JsonCommandOptions &
          LocationOptions & { sinProrroga?: boolean; tipo: LegalDeadlineProfile },
      ) => {
        const output = getOutputOptions(program, options);
        const startYear = Number(from.slice(0, 4));
        const endYear = Number(addCalendarDays(from, days * 2 + 15).slice(0, 4));
        const holidays = await loadHolidayRange(startYear, endYear, {
          ...toHolidayOptions(options),
          bank: options.tipo === "bancario",
        });
        const result = addLegalDeadline(from, days, {
          extendIfNonBusinessDay: !options.sinProrroga,
          holidays,
          profile: options.tipo,
        });

        if (output.json) {
          printJson(result);
          return;
        }

        process.stdout.write(
          `${from} + ${days} días (${result.profile}, ${result.legalBasis}) = ${result.dueDate}\n`,
        );

        if (result.extendedFromNonBusinessDay) {
          process.stdout.write(
            `  Prorrogado desde ${result.rawDueDate} por caer en día inhábil.\n`,
          );
        }
      },
    );

  program
    .command("credito-uf")
    .description(
      "Simula un credito en UF (sistema frances, dividendo, tasa efectiva y proyeccion).",
    )
    .argument("<uf>", "capital solicitado en UF", parseAmount)
    .argument("<tasa>", "tasa anual nominal en porcentaje (ej. 4,8)", parseAmount)
    .argument("<anios>", "plazo en años (1-40)", parseInteger("anios", 1, 40))
    .option("--seguro <uf>", "seguros mensuales en UF", parseAmount, 0)
    .option(
      "--valor-uf <clp>",
      "valor actual de la UF en CLP para ver dividendos en pesos",
      parseAmount,
    )
    .option("--inflacion <pct>", "inflacion anual estimada de la UF en %", parseAmount, 3.5)
    .option("--tabla", "incluye tabla de amortizacion en salida JSON")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      (
        principalUf: number,
        annualRatePercent: number,
        years: number,
        options: JsonCommandOptions & {
          inflacion: number;
          seguro: number;
          tabla?: boolean;
          valorUf?: number;
        },
      ) => {
        const output = getOutputOptions(program, options);
        const result = calculateUfLoan({
          annualRatePercent,
          includeSchedule: Boolean(options.tabla),
          monthlyInsuranceUf: options.seguro,
          principalUf,
          projectedAnnualUfInflationPercent: options.inflacion,
          ufValue: options.valorUf,
          years,
        });

        if (output.json) {
          printJson(result);
          return;
        }

        const rows: Array<[string, string]> = [
          ["Capital", `${formatNumber(result.principalUf)} UF`],
          ["Plazo", `${result.years} años (${result.months} cuotas)`],
          [
            "Tasa",
            `${formatNumber(result.annualRatePercent)}% nominal (${formatNumber(result.effectiveAnnualRatePercent)}% efectiva anual)`,
          ],
          ["Dividendo base", `${formatNumber(result.monthlyPaymentUf)} UF/mes`],
          ["Dividendo con seguros", `${formatNumber(result.totalMonthlyPaymentUf)} UF/mes`],
          ["Intereses totales", `${formatNumber(result.totalInterestUf)} UF`],
          [
            "Total a pagar",
            `${formatNumber(result.totalPaidUf)} UF (${result.totalToPrincipalRatio}x)`,
          ],
        ];

        if (result.clp) {
          rows.push([
            "Dividendo hoy (CLP)",
            formatAmount(result.clp.totalMonthlyPaymentClp, "clp"),
          ]);
        }

        printRows(["concepto", "valor"], rows);
      },
    );

  program
    .command("leyes")
    .description("Busca leyes y normas chilenas en el catalogo local y en BCN / LeyChile (SPARQL).")
    .argument(
      "<query>",
      "nombre, alias, numero de ley o idNorma (ej. 'codigo del trabajo', 'ley 19880')",
    )
    .option("--limit <limit>", "cantidad de resultados (1-20)", parseInteger("limit", 1, 20), 10)
    .option("--offline", "busca solo en el catalogo local de 24 normas fundamentales")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (query: string, options: JsonCommandOptions & { limit: number; offline?: boolean }) => {
        const output = getOutputOptions(program, options);
        const response = await searchLaws(query, {
          limit: options.limit,
          offline: options.offline,
        });

        if (output.json) {
          printJson({ query, ...response });
          return;
        }

        if (response.results.length === 0) {
          process.stdout.write(`No se encontraron normas para "${query}".\n`);
          return;
        }

        printRows(
          ["idNorma", "norma", "publicacion", "url"],
          response.results.map((item) => [
            item.idNorma,
            item.shortName ??
              item.title ??
              `${item.type ?? "Norma"} ${item.number ?? item.idNorma}`,
            item.publicationDate ?? "",
            item.url,
          ]),
        );

        for (const warning of response.warnings) {
          process.stdout.write(`Aviso: ${warning}\n`);
        }
      },
    );

  program
    .command("ley")
    .description(
      "Consulta metadata, cita formal o un articulo exacto de una ley chilena (BCN / LeyChile).",
    )
    .argument(
      "<norma>",
      "alias, numero o idNorma (ej. 'codigo del trabajo', 'ley 19880', '207436')",
    )
    .option(
      "-a, --articulo <articulo>",
      "numero de articulo a citar/extraer (ej. '161', '161 bis')",
    )
    .option("--offline", "no contacta la red; devuelve metadata y cita local")
    .option("--json", "emite salida JSON para agentes y scripts")
    .action(
      async (
        norma: string,
        options: JsonCommandOptions & { articulo?: string; offline?: boolean },
      ) => {
        const output = getOutputOptions(program, options);

        if (options.articulo) {
          const result = await getLawArticle(norma, options.articulo, {
            offline: options.offline,
          });

          if (output.json) {
            printJson(result);
            return;
          }

          process.stdout.write(`${result.citation}\n`);
          if (result.article) {
            process.stdout.write(`\n${result.article.text}\n`);
          } else if (result.notice) {
            process.stdout.write(`${result.notice}\n`);
          }
          return;
        }

        const document = await getLaw(norma, { offline: options.offline });

        if (output.json) {
          printJson(document);
          return;
        }

        printRows(
          ["campo", "valor"],
          [
            ["idNorma", document.reference.idNorma],
            ["nombre", document.reference.shortName ?? document.reference.title ?? ""],
            [
              "tipo / número",
              `${document.reference.type ?? ""} ${document.reference.number ?? ""}`.trim(),
            ],
            ["publicación", document.reference.publicationDate ?? ""],
            [
              "texto descargado",
              document.textAvailable
                ? `sí (${document.norm?.articles.length ?? 0} artículos)`
                : "no",
            ],
            ["url oficial", document.url],
          ],
        );

        if (document.notice) {
          process.stdout.write(`${document.notice}\n`);
        }
      },
    );

  program
    .command("mcp")
    .description("Inicia servidor MCP stdio. Preferir CLI para agentes simples.")
    .action(async () => {
      await startMcpServer();
    });

  return program;
}

function getOutputOptions(program: Command, commandOptions?: JsonCommandOptions): GlobalOptions {
  return {
    json: Boolean(program.opts<GlobalOptions>().json || commandOptions?.json),
  };
}

async function printIndicator(
  program: Command,
  code: string,
  date: string | undefined,
  options: JsonCommandOptions,
): Promise<void> {
  const output = getOutputOptions(program, options);
  const indicator = await getIndicator(code, { date });

  if (output.json) {
    printJson({ indicator });
    return;
  }

  process.stdout.write(
    `${indicator.date} ${indicator.name}: ${indicator.value} ${indicator.unit}\n`,
  );
}

function printHolidayList(title: string, holidays: Array<{ date: string; name: string }>): void {
  if (holidays.length === 0) {
    return;
  }

  process.stdout.write(`${title}:\n`);
  printRows(
    ["fecha", "nombre"],
    holidays.map((holiday) => [holiday.date, holiday.name]),
  );
}

function describeTimeChange(change: {
  localBefore: string;
  localAfter: string;
  clocks: string;
}): string {
  const [day, time] = change.localBefore.split("T");
  const after = change.localAfter.split("T")[1];

  return `${day} a las ${time} se ${change.clocks === "atrasar" ? "atrasan" : "adelantan"} los relojes a las ${after}`;
}

function parseWordCurrency(value: string): WordCurrency {
  const key = value.trim().toLowerCase();
  const aliases: Record<string, WordCurrency> = {
    $: "clp",
    peso: "clp",
    pesos: "clp",
    usd: "dolar",
    dólar: "dolar",
    dolares: "dolar",
    eur: "euro",
    ninguna: "none",
  };
  const unit = key in WORD_CURRENCIES ? (key as WordCurrency) : aliases[key];

  if (!unit) {
    throw new InvalidArgumentError(`Unidad no soportada: ${value}`);
  }

  return unit;
}

function parseAmount(value: string): number {
  try {
    return parseChileanNumber(value);
  } catch (error) {
    throw new InvalidArgumentError(error instanceof Error ? error.message : String(error));
  }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 4 }).format(value);
}

function formatAmount(value: number, unit: string): string {
  return unit === "clp"
    ? `$${formatNumber(value)}`
    : `${formatNumber(value)} ${unit.toUpperCase()}`;
}

function parseInteger(label: string, min: number, max: number) {
  return (value: string): number => {
    const parsed = Number(value);

    if (!/^\d+$/.test(value.trim()) || parsed < min || parsed > max) {
      throw new InvalidArgumentError(`${label} debe ser un entero entre ${min} y ${max}.`);
    }

    return parsed;
  };
}

function parseChoice<T extends string>(label: string, allowed: readonly T[]) {
  return (value: string): T => {
    const normalized = value.trim().toLowerCase() as T;

    if (!allowed.includes(normalized)) {
      throw new InvalidArgumentError(`${label} debe ser uno de: ${allowed.join(", ")}.`);
    }

    return normalized;
  };
}

async function loadHolidayRange(
  startYear: number,
  endYear: number,
  options: { bank?: boolean; commune?: string; region?: string },
) {
  const years: number[] = [];

  for (let year = startYear; year <= endYear; year += 1) {
    years.push(year);
  }

  const lists = await Promise.all(years.map((year) => getHolidays(year, options)));

  return lists.flat();
}

function parseIsoDate(value: string): string {
  try {
    return assertIsoDate(value);
  } catch {
    throw new InvalidArgumentError("se esperaba una fecha valida YYYY-MM-DD.");
  }
}
