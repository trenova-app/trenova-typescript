export interface Config {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  retries?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
  idempotencyKey?: string;
}

export interface Problem {
  type?: string;
  title?: string;
  detail?: string;
  errors?: { path: string; code: string; message: string }[];
  [key: string]: unknown;
}

export class TrenovaError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem,
  ) {
    super(
      problem.detail ??
        problem.title ??
        "Trenova request failed (" + status + ")",
    );
    this.name = "TrenovaError";
  }
}

export function segment(id: string): string {
  if (!id || id === "." || id === "..")
    throw new TypeError("Invalid path parameter");
  return encodeURIComponent(id);
}

function sleep(ms: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export class Transport {
  readonly #origin: string;
  readonly #token: string;
  readonly #timeout: number;
  readonly #retries: number;

  constructor(config: Config) {
    const url = new URL(config.baseUrl);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    ) {
      throw new TypeError(
        "Expected an HTTPS origin or local development server",
      );
    }
    if (!config.apiKey || /\s/.test(config.apiKey))
      throw new TypeError("Invalid API key");
    this.#origin = url.origin;
    this.#token = config.apiKey;
    this.#timeout = config.timeoutMs ?? 30000;
    this.#retries = config.retries ?? 2;
    if (
      !Number.isInteger(this.#retries) ||
      this.#retries < 0 ||
      this.#retries > 10 ||
      !Number.isSafeInteger(this.#timeout) ||
      this.#timeout <= 0
    )
      throw new RangeError("Invalid timeout or retries");
  }

  async call<T>(
    method: string,
    path: string,
    query: object | undefined,
    body: unknown,
    keyed: boolean,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = new URL(this.#origin + path);
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value == null) continue;
      for (const part of Array.isArray(value) ? value : [value])
        url.searchParams.append(name, String(part));
    }
    const headers = new Headers({
      Authorization: "Bearer " + this.#token,
      Accept: "application/json",
    });
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (keyed)
      headers.set(
        "Idempotency-Key",
        options.idempotencyKey || crypto.randomUUID(),
      );
    const payload = JSON.stringify(body);
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(this.#timeout);
      const signal = options.signal
        ? AbortSignal.any([timeout, options.signal])
        : timeout;
      const response = await fetch(url, {
        method,
        headers,
        body: payload,
        signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
      if (response.ok)
        return response.status === 204
          ? (undefined as T)
          : ((await response.json()) as T);
      const retryAfter = response.headers.get("Retry-After");
      const delay =
        retryAfter === null ? 100 * 2 ** attempt : Number(retryAfter) * 1000;
      if (
        (method === "GET" || keyed) &&
        attempt < this.#retries &&
        [429, 502, 503, 504].includes(response.status) &&
        delay >= 0 &&
        delay <= this.#timeout
      ) {
        await response.body?.cancel();
        await sleep(delay, options.signal);
        continue;
      }
      const problem = await response.json().catch(() => null);
      throw new TrenovaError(response.status, problem ?? {});
    }
  }
}
