# ChileKit

[![CI](https://github.com/ferando855/chilekit/actions/workflows/ci.yml/badge.svg)](https://github.com/ferando855/chilekit/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ferando855/chilekit/actions/workflows/codeql.yml/badge.svg)](https://github.com/ferando855/chilekit/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ferando855/chilekit/badge)](https://scorecard.dev/viewer/?uri=github.com/ferando855/chilekit)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Librería TypeScript, **CLI** con salida JSON y **servidor MCP** de reglas de negocio y
datos públicos de Chile: boletas de honorarios, sueldo líquido y costo empleador, Impuesto
Único (SII), finiquitos, plazos legales, IVA, créditos en UF, leyes de BCN/LeyChile,
feriados, indicadores económicos, regiones/comunas con búsqueda fuzzy y datos.gob.cl.

```ts
import { calculateHonorariosFromNet, solveGrossFromNet } from "@chilekit/core";

// ¿Por cuánto emitir una boleta en 2026 para recibir $1.200.000 líquidos? (Ley 21.133)
calculateHonorariosFromNet(1_200_000, { year: 2026 });
// -> { gross: 1415929, retention: 215929, net: 1200000, ratePercent: 15.25, exactMatch: true }

// ¿Qué sueldo base bruto ofrecer para $2.000.000 líquidos y cuánto le cuesta a la empresa?
solveGrossFromNet(2_000_000, { afp: "modelo", uf: 39_500, utm: 71_721 });
```

```bash
$ npx @chilekit/cli plazo 2026-09-17 10 --tipo judicial
2026-09-17 + 10 días (judicial, Código de Procedimiento Civil, art. 66) = 2026-10-01

$ npx @chilekit/cli ley "codigo del trabajo" --articulo 161 --offline
Artículo 161 del Código del Trabajo (DFL N° 1, de 2003, del Ministerio del Trabajo y Previsión Social)...
```

Los modelos de lenguaje y los sistemas internos suelen equivocarse con las reglas locales
chilenas (topes en UF, tramos en UTM, proyección de vacaciones a días corridos, plazos
judiciales vs. administrativos, feriados comunales y citas de LeyChile). ChileKit los
resuelve de forma determinista y trazable, sin credenciales obligatorias y sin rutificadores.

> **English:** ChileKit is a zero-dependency Chilean domain rules library (`@chilekit/core`),
> JSON CLI, and hardened MCP server covering payroll/IUSC taxes, honorarios, severance
> (finiquito), legal deadlines, IVA, UF loans, BCN/LeyChile legislation, holidays, economic
> indicators, fuzzy territorial lookups, and open datasets — tested against an adversarial
> security and fuzzing suite. See [docs/threat-model.md](docs/threat-model.md).

## Conectar a tu agente

El servidor MCP corre por stdio con `npx -y @chilekit/mcp`. No requiere API keys.

<details open>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add chilekit -- npx -y @chilekit/mcp
```
</details>

<details>
<summary><b>Claude Desktop</b> (<code>claude_desktop_config.json</code>)</summary>

```json
{
  "mcpServers": {
    "chilekit": {
      "command": "npx",
      "args": ["-y", "@chilekit/mcp"]
    }
  }
}
```
</details>

<details>
<summary><b>Cursor</b> (<code>.cursor/mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "chilekit": {
      "command": "npx",
      "args": ["-y", "@chilekit/mcp"]
    }
  }
}
```
</details>

<details>
<summary><b>VS Code</b> (<code>.vscode/mcp.json</code>)</summary>

```json
{
  "servers": {
    "chilekit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@chilekit/mcp"]
    }
  }
}
```
</details>

<details>
<summary><b>Codex CLI</b> (<code>~/.codex/config.toml</code>)</summary>

```toml
[mcp_servers.chilekit]
command = "npx"
args = ["-y", "@chilekit/mcp"]
```
</details>

Las tools devuelven `structuredContent` (JSON tipado) además de texto. El servidor está
preparado para el [registro oficial de MCP](https://registry.modelcontextprotocol.io) como
`io.github.ferando855/chilekit`.

¿Tu agente ejecuta comandos de shell? Entonces no necesitas MCP: `chilekit <comando> --json`
es el contrato recomendado ([docs/agents.md](docs/agents.md)). También hay una
[Agent Skill](skills/chilekit/SKILL.md) lista para copiar.

## Comandos

| Comando | Qué hace |
|---|---|
| `chilekit honorarios <monto>` | Boleta de honorarios bruto ↔ líquido con tasa legal por año (`--desde liquido`, `--comparar`) |
| `chilekit sueldo <monto>` | Sueldo líquido, Impuesto Único (SII) y costo empleador (`--desde liquido`, `--afp`, `--isapre`) |
| `chilekit finiquito <inicio> <termino> <sueldo>` | Indemnización años de servicio, aviso previo, AFC y vacaciones proyectadas a días corridos |
| `chilekit plazo <fecha> <dias>` | Plazo legal chileno (`--tipo judicial\|administrativo\|bancario\|corridos`) |
| `chilekit iva <monto>` | IVA 19% (DL 825) desde neto o total bruto (`--desde total`) |
| `chilekit credito-uf <uf> <tasa> <anios>` | Simulador de crédito en UF (dividendo, tasa efectiva, proyección CLP y tabla) |
| `chilekit leyes <query>` | Busca leyes chilenas en el catálogo curado y en BCN / LeyChile (SPARQL) |
| `chilekit ley <norma> [--articulo <n>]` | Metadata, cita formal y artículo exacto de una ley chilena (BCN / LeyChile) |
| `chilekit feriados [año]` | Feriados del año |
| `chilekit feriado [fecha]` | ¿Es feriado esa fecha? |
| `chilekit proximo-feriado [fecha]` | Próximo feriado y cuántos días faltan |
| `chilekit habiles <desde> <hasta>` | Días hábiles en `(desde, hasta]` |
| `chilekit sumar-habiles <fecha> <n>` | Fecha tras sumar `n` días hábiles |
| `chilekit indicadores` | Último valor de los 11 indicadores |
| `chilekit indicador <codigo> [fecha]` | UF, dólar, euro, UTM, IPC, Imacec, TPM, IVP, cobre, desempleo, bitcoin |
| `chilekit uf` · `dolar` · `utm` | Atajos |
| `chilekit convertir <monto> <de> [a]` | Convierte entre pesos, UF, UTM, dólar y euro (`3,5 uf`, `1.500.000 clp uf`) |
| `chilekit reajustar <monto> <desde> [hasta]` | Reajusta pesos por la variación de la UF entre dos fechas |
| `chilekit hora [--comuna]` | Hora oficial y próximo cambio de hora (continental, Magallanes, Isla de Pascua) |
| `chilekit cambio-hora [año]` | Cambios de hora del año en cada huso |
| `chilekit en-palabras <monto> [unidad]` | Monto en palabras para documentos: `$1.500.000 (un millón quinientos mil pesos)` |
| `chilekit rut <rut>` | Valida dígito verificador localmente |
| `chilekit regiones` | Las 16 regiones |
| `chilekit comunas --region <region>` | Comunas de una región (`"Biobío"`, `8`, `VIII`, `RM`, `CL-VS`) |
| `chilekit comuna <nombre>` | Comuna con búsqueda tolerante a typos/alias/CUT, ISO, huso horario y días de vacaciones |
| `chilekit datasets <query>` | Busca en datos.gob.cl |
| `chilekit sources` · `source <id>` · `search <query>` | Catálogo de fuentes |
| `chilekit mcp` | Servidor MCP por stdio |

Todos aceptan `--json`. `habiles` y `sumar-habiles` aceptan `--sabado-habil` para plazos
que solo excluyen domingos y festivos.

Los comandos de feriados, días hábiles, plazos y finiquito aceptan `--region`, `--comuna`
y `--bancario` para incluir feriados regionales/comunales (Arica 7 jun, Chillán 20 ago,
bancario 31 dic) y detectar automáticamente zonas extremas de 20 días de vacaciones
(Magallanes, Aysén y Provincia de Palena).

## Tools MCP

| Tool | Red | Descripción |
|---|:---:|---|
| `calculate_honorarios` · `calculate_iva` · `calculate_uf_loan` | | Honorarios (Ley 21.133), IVA 19% y simulador de créditos en UF, local |
| `calculate_salary` | ✓ | Liquidación sueldo líquido, Impuesto Único y costo empleador (local si se pasan UF/UTM) |
| `calculate_finiquito` · `calculate_legal_deadline` | ✓ | Finiquito laboral y plazos legales con feriados chilenos (2026-2027 sin red) |
| `search_laws` · `get_law` · `get_law_article` | ✓ | Búsqueda SPARQL, citas formales y artículos en BCN / LeyChile (`BCN_API_KEY` opcional) |
| `get_holidays` · `get_holiday` · `get_next_holiday` | ✓ | Feriados (2026-2027 sin red) |
| `count_business_days` · `add_business_days` | ✓ | Aritmética de días hábiles, con los feriados considerados |
| `get_economic_indicator` · `get_latest_indicators` | ✓ | Indicadores económicos |
| `convert_currency` · `adjust_by_uf` | ✓ | Conversión CLP/UF/UTM/USD/EUR y reajuste por UF |
| `search_open_datasets` | ✓ | Datasets de datos.gob.cl |
| `get_chile_time` · `get_time_changes` | | Hora oficial y cambios de hora, sin red |
| `amount_to_words` | | Montos en palabras (pesos, UF, UTM, dólares, euros), local |
| `validate_rut` | | Dígito verificador, local |
| `list_regions` · `list_communes` · `get_commune_info` · `search_communes_fuzzy` · `get_commune_metadata` | | División territorial, búsqueda fuzzy/alias y metadata (CUT, ISO, huso, zona extrema) |
| `search_chile_sources` · `get_source_manifest` | | Catálogo de fuentes |

Todas son de solo lectura y lo declaran con `readOnlyHint`. Las que salen a internet
declaran `openWorldHint`.

## Fuentes

Cada fuente tiene un manifiesto con origen, oficialidad, autenticación, formatos y
frescura esperada (`chilekit source <id>`).

| Fuente | Datos | Oficial | Estado |
|---|---|:---:|---|
| [Boostr / FeriadosApp](https://docs.boostr.cl/reference/holidays-info) | Feriados | No | Disponible, con snapshot local 2026-2027 |
| [@clregions/data](https://github.com/piperubio/clregions) | Regiones y comunas (BCN/SIIT, ISO) | No | Disponible, sin red |
| [mindicador.cl](https://mindicador.cl/) | Indicadores económicos | No | Disponible |
| [datos.gob.cl](https://datos.gob.cl/) | Datasets abiertos (CKAN) | Sí | Disponible |
| [BCN / LeyChile](https://www.bcn.cl/leychile) | Legislación chilena (SPARQL + XML) | Sí | Disponible (texto completo con `BCN_API_KEY` opcional) |
| Banco Central, ChileCompra, INE, SERVEL, SINCA, CNE, IDE Chile, SNIFA | Varios | Sí | Manifiesto; conector en el roadmap |

Los valores que vienen de fuentes no oficiales incluyen `sourceId` y fecha real de
publicación, para que el agente pueda citar y detectar datos desactualizados.

## Seguridad

ChileKit asume que quien lo invoca es un agente y que los datos de terceros pueden ser
hostiles:

- Solo contacta hosts de una allowlist, por HTTPS en puerto por defecto y sin credenciales en URL, con timeout y tope de tamaño en streaming.
- Limpia el texto externo de secuencias de terminal, caracteres invisibles y payloads
  largos antes de entregarlo; parser XML inmune a XXE/Billion Laughs y escape estricto anti SPARQL-injection.
- Suite adversarial y de fuzzing determinístico (`adversarial.test.ts` e `invariants.test.ts`).
- No tiene tools con efectos laterales ni telemetría.
- CI con CodeQL, zizmor, dependency review, OpenSSF Scorecard y acciones fijadas por SHA.

Detalle en [docs/threat-model.md](docs/threat-model.md). Para reportar vulnerabilidades,
ver [SECURITY.md](SECURITY.md).

## Principios de datos

- Solo datos públicos, institucionales o agregados.
- Nada de scraping de personas ni rutificadores. El RUT solo se valida localmente como
  formato y dígito verificador ([docs/privacy.md](docs/privacy.md)).
- Toda fuente declara origen, licencia o términos, frescura y limitaciones.

## Desarrollo

```bash
pnpm install
pnpm check   # lint, typecheck, tests, build, smoke test de binarios y audit
```

Monorepo con cuatro paquetes:

| Paquete | Rol |
|---|---|
| [`@chilekit/core`](packages/core) | Librería sin dependencias de reglas chilenas (honorarios, sueldo/IUSC, finiquito, plazos, IVA, crédito UF, RUT, palabras, saneamiento) |
| [`@chilekit/sources`](packages/sources) | Conectores, manifiestos y cliente HTTP endurecido |
| [`@chilekit/cli`](packages/cli) | Binario `chilekit` |
| [`@chilekit/mcp`](packages/mcp) | Binario `chilekit-mcp` |

Ver [CONTRIBUTING.md](CONTRIBUTING.md) para agregar fuentes y [docs/roadmap.md](docs/roadmap.md)
para lo que viene.

## Licencia

MIT. Ver [LICENSE](LICENSE).
