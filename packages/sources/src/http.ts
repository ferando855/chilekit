import { VERSION } from "./version.js";

export type FetchLike = typeof fetch;

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_HEADER_VALUE_LENGTH = 4_096;

// Unicos hosts que ChileKit contacta. Cualquier otro destino (incluido un redirect)
// se rechaza, asi un conector nunca puede usarse para alcanzar redes internas.
export const ALLOWED_HOSTS = new Set([
  "api.boostr.cl",
  "datos.bcn.cl",
  "datos.gob.cl",
  "mindicador.cl",
  "www.bcn.cl",
]);

// Headers que un conector puede fijar. Los sensibles (credenciales) solo viajan al
// host del request original: un redirect a otro host permitido no los recibe.
const ALLOWED_REQUEST_HEADERS = new Set(["accept", "authorization", "x-api-key"]);
const SENSITIVE_REQUEST_HEADERS = new Set(["authorization", "x-api-key"]);

export interface FetchJsonOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface FetchTextOptions extends FetchJsonOptions {
  /** Solo `accept`, `authorization` y `x-api-key`; cualquier otro se rechaza. */
  headers?: Record<string, string>;
}

export class SourceRequestError extends Error {
  constructor(
    message: string,
    readonly sourceHost: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "SourceRequestError";
  }
}

export async function fetchJson(
  url: URL | string,
  options: FetchTextOptions = {},
): Promise<unknown> {
  const { host, text } = await fetchWithPolicy(url, options, "application/json");

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SourceRequestError(`${host} returned invalid JSON`, host);
  }
}

/**
 * Igual que `fetchJson` (allowlist, redirects validados, timeout unico, tope de bytes)
 * pero devuelve el cuerpo como texto, para fuentes XML o HTML.
 */
export async function fetchText(
  url: URL | string,
  options: FetchTextOptions = {},
): Promise<string> {
  const { text } = await fetchWithPolicy(url, options, "text/plain, */*;q=0.5");

  return text;
}

async function fetchWithPolicy(
  url: URL | string,
  options: FetchTextOptions,
  defaultAccept: string,
): Promise<{ host: string; text: string }> {
  const target = parseTarget(url);
  assertAllowedUrl(target);

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? resolveTimeout();
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const extraHeaders = validateRequestHeaders(options.headers, target.host);

  // Un unico signal cubre conexion, redirects y lectura del body.
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    const response = await fetchFollowingAllowedRedirects(
      target,
      fetchImpl,
      signal,
      defaultAccept,
      extraHeaders,
    );

    if (!response.ok) {
      await discardBody(response);
      throw new SourceRequestError(
        `${target.host} returned ${response.status}`,
        target.host,
        response.status,
      );
    }

    const text = await readTextWithLimit(response, maxBytes, target.host);

    return { host: target.host, text };
  } catch (error) {
    if (error instanceof SourceRequestError) {
      throw error;
    }

    const reason =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        ? `sin respuesta tras ${timeoutMs} ms`
        : error instanceof Error
          ? error.message
          : String(error);
    throw new SourceRequestError(`${target.host}: ${reason}`, target.host);
  }
}

function parseTarget(url: URL | string): URL {
  try {
    return new URL(url);
  } catch {
    throw new SourceRequestError("URL invalida", "invalid");
  }
}

function validateRequestHeaders(
  headers: Record<string, string> | undefined,
  host: string,
): Array<[string, string]> {
  if (!headers) {
    return [];
  }

  return Object.entries(headers).map(([rawName, value]) => {
    const name = rawName.toLowerCase();

    if (!ALLOWED_REQUEST_HEADERS.has(name)) {
      throw new SourceRequestError(`Header no permitido: ${name.slice(0, 40)}`, host);
    }

    // Sin CR/LF ni otros controles: evita header splitting y valores corruptos.
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      value.length > MAX_HEADER_VALUE_LENGTH ||
      hasControlChars(value)
    ) {
      throw new SourceRequestError(`Valor invalido para el header ${name}`, host);
    }

    return [name, value];
  });
}

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }

  return false;
}

/**
 * Sigue redirects manualmente y valida cada destino contra la allowlist ANTES de
 * contactarlo. Con redirect: "follow" el request al host no permitido ya habria salido.
 */
async function fetchFollowingAllowedRedirects(
  target: URL,
  fetchImpl: FetchLike,
  signal: AbortSignal,
  defaultAccept: string,
  extraHeaders: Array<[string, string]>,
): Promise<Response> {
  let current = target;

  for (let hop = 0; ; hop += 1) {
    assertAllowedUrl(current);

    const headers: Record<string, string> = {
      accept: defaultAccept,
      "user-agent": `chilekit/${VERSION} (+https://github.com/ferando855/chilekit)`,
    };

    for (const [name, value] of extraHeaders) {
      if (!SENSITIVE_REQUEST_HEADERS.has(name) || current.host === target.host) {
        headers[name] = value;
      }
    }

    const response = await fetchImpl(current, {
      headers,
      redirect: "manual",
      signal,
    });
    const location = response.headers.get("location");

    if (response.status >= 300 && response.status < 400 && location) {
      await discardBody(response);

      if (hop >= MAX_REDIRECTS) {
        throw new SourceRequestError(`${target.host}: demasiados redirects`, target.host);
      }

      current = new URL(location, current);
      continue;
    }

    if (response.url) {
      assertAllowedUrl(new URL(response.url));
    }

    return response;
  }
}

/**
 * Solo HTTPS, solo hosts de la allowlist, solo el puerto por defecto y sin
 * credenciales embebidas (`https://user:pass@host`).
 */
export function assertAllowedUrl(url: URL): void {
  if (
    url.protocol !== "https:" ||
    !ALLOWED_HOSTS.has(url.hostname) ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new SourceRequestError(`Destino no permitido: ${url.origin}`, url.hostname);
  }
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // El body ya estaba cerrado o con error; no hay nada que liberar.
  }
}

async function readTextWithLimit(response: Response, maxBytes: number, host: string) {
  const declared = Number(response.headers.get("content-length"));

  if (Number.isFinite(declared) && declared > maxBytes) {
    await discardBody(response);
    throw new SourceRequestError(`${host}: respuesta excede ${maxBytes} bytes`, host);
  }

  if (!response.body) {
    return "";
  }

  // El Content-Length puede mentir o faltar (chunked): el tope real se mide al leer.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    received += value.byteLength;

    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SourceRequestError(`${host}: respuesta excede ${maxBytes} bytes`, host);
    }

    chunks.push(value);
  }

  return new TextDecoder().decode(Buffer.concat(chunks));
}

function resolveTimeout(): number {
  const fromEnv = Number(process.env.CHILEKIT_TIMEOUT_MS);

  return Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv <= 120_000
    ? fromEnv
    : DEFAULT_TIMEOUT_MS;
}
