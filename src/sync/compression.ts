export type SyncPayloadEncoding = 'gzip+b64' | 'plain';

export interface CompressedPayload {
  data: string;
  encoding: SyncPayloadEncoding;
}

const BASE64_CHUNK_SIZE = 0x8000;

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

async function readStreamToUint8(readable: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function compressToBase64(text: string): Promise<CompressedPayload> {
  if (typeof CompressionStream === 'undefined' || typeof btoa === 'undefined') {
    return { data: text, encoding: 'plain' };
  }

  try {
    const input = new TextEncoder().encode(text);
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const writePromise = writer.write(input).then(() => writer.close());
    const readPromise = readStreamToUint8(cs.readable);
    const [, compressed] = await Promise.all([writePromise, readPromise]);
    return {
      data: uint8ToBase64(compressed),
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

  if (typeof DecompressionStream === 'undefined' || typeof atob === 'undefined') {
    throw new Error('Bu cihaz gzip sıkıştırılmış not verisini açmayı desteklemiyor.');
  }

  const bytes = base64ToUint8(data);
  const inputCopy = new Uint8Array(bytes.byteLength);
  inputCopy.set(bytes);
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(inputCopy).then(() => writer.close());
  const readPromise = readStreamToUint8(ds.readable);
  const [, decompressed] = await Promise.all([writePromise, readPromise]);
  return new TextDecoder().decode(decompressed);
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
      const secs = Math.round(timeoutMs / 1000);
      throw new Error(
        stepLabel
          ? `Bulut bağlantısı zaman aşımına uğradı (${stepLabel}, ${secs} sn). İnternet bağlantınızı kontrol edip tekrar deneyin.`
          : `Bulut bağlantısı zaman aşımına uğradı (${secs} sn). İnternet bağlantınızı kontrol edip tekrar deneyin.`,
      );
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}
