export type SyncPayloadEncoding = 'gzip+b64' | 'plain';

export interface CompressedPayload {
  data: string;
  encoding: SyncPayloadEncoding;
}

const BASE64_CHUNK_SIZE = 0x8000;
const GZIP_TIMEOUT_MS = 15_000;

export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + BASE64_CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);

    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        globalThis.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function makeSingleChunkStream(bytes: Uint8Array<ArrayBuffer>): ReadableStream<BufferSource> {
  return new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export async function compressToBase64(text: string): Promise<CompressedPayload> {
  if (
    typeof CompressionStream === 'undefined' ||
    typeof ReadableStream === 'undefined' ||
    typeof btoa === 'undefined'
  ) {
    return { data: text, encoding: 'plain' };
  }

  try {
    const input = new TextEncoder().encode(text);
    const stream = makeSingleChunkStream(input).pipeThrough(new CompressionStream('gzip'));
    const buffer = await withTimeout(
      new Response(stream).arrayBuffer(),
      GZIP_TIMEOUT_MS,
      'Veri sıkıştırma zaman aşımına uğradı.',
    );
    return {
      data: uint8ToBase64(new Uint8Array(buffer)),
      encoding: 'gzip+b64',
    };
  } catch {
    return { data: text, encoding: 'plain' };
  }
}

export async function decompressFromBase64(
  data: string,
  encoding: SyncPayloadEncoding,
): Promise<string> {
  if (encoding === 'plain') {
    return data;
  }

  if (
    typeof DecompressionStream === 'undefined' ||
    typeof ReadableStream === 'undefined' ||
    typeof atob === 'undefined'
  ) {
    throw new Error('Bu cihaz gzip sıkıştırılmış not verisini açmayı desteklemiyor.');
  }

  const bytes = base64ToUint8(data);
  const inputCopy = new Uint8Array(bytes.byteLength);
  inputCopy.set(bytes);
  const stream = makeSingleChunkStream(inputCopy).pipeThrough(
    new DecompressionStream('gzip'),
  );
  return withTimeout(
    new Response(stream).text(),
    GZIP_TIMEOUT_MS,
    'Sıkıştırılmış not verisi açılırken zaman aşımına uğradı.',
  );
}

function buildTimeoutError(timeoutMs: number, stepLabel?: string): Error {
  const secs = Math.round(timeoutMs / 1000);
  return new Error(
    stepLabel
      ? `Bulut bağlantısı zaman aşımına uğradı (${stepLabel}, ${secs} sn). İnternet bağlantınızı kontrol edip tekrar deneyin.`
      : `Bulut bağlantısı zaman aşımına uğradı (${secs} sn). İnternet bağlantınızı kontrol edip tekrar deneyin.`,
  );
}

export async function fetchWithTimeout(
  fetchFn: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  stepLabel?: string,
): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  const onCallerAbort = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetchFn(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw buildTimeoutError(timeoutMs, stepLabel);
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function fetchTextWithTimeout(
  fetchFn: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  stepLabel?: string,
): Promise<{ response: Response; text: string }> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  const onCallerAbort = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchFn(input, {
      ...init,
      signal: controller.signal,
    });

    if (response.status === 304 || response.status === 404 || response.status === 204) {
      return { response, text: '' };
    }

    const text = await response.text();
    return { response, text };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw buildTimeoutError(timeoutMs, stepLabel);
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function fetchJsonWithTimeout<T>(
  fetchFn: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  stepLabel?: string,
): Promise<{ response: Response; data: T | null; rawText: string }> {
  const { response, text } = await fetchTextWithTimeout(
    fetchFn,
    input,
    init,
    timeoutMs,
    stepLabel,
  );
  if (!text || !text.trim()) {
    return { response, data: null, rawText: text };
  }
  return { response, data: JSON.parse(text) as T, rawText: text };
}
