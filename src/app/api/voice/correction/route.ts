import { authorize } from '@/lib/shop-authorization';

const MAX_WAV_BYTES = 44 + 16_000 * 2 * 12;
const MIN_WAV_BYTES = 44 + 16_000 * 2 / 10;
const GNANI_STT_URL = 'https://api.vachana.ai/stt/v3';

const errorResponse = (error: string, status: number) => Response.json({ error }, { status });

// Accept the exact mono PCM WAV layout emitted by Retlex, including its duration.
function validWav(bytes: Uint8Array) {
  const wav = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return bytes.length >= MIN_WAV_BYTES && bytes.length % 2 === 0
    && wav.getUint32(0) === 0x52494646 && wav.getUint32(4, true) === bytes.length - 8
    && wav.getUint32(8) === 0x57415645 && wav.getUint32(12) === 0x666d7420
    && wav.getUint32(16, true) === 16 && wav.getUint16(20, true) === 1
    && wav.getUint16(22, true) === 1 && wav.getUint32(24, true) === 16_000
    && wav.getUint32(28, true) === 32_000 && wav.getUint16(32, true) === 2
    && wav.getUint16(34, true) === 16 && wav.getUint32(36) === 0x64617461
    && wav.getUint32(40, true) === bytes.length - 44;
}

export async function POST(request: Request) {
  // The billing UI sends this header automatically. Reject cross-site browser uploads.
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return errorResponse('Voice correction must be requested from Retlex.', 403);
  }
  const apiKey = process.env.GNANI_API_KEY?.trim();
  if (!apiKey) return errorResponse('Voice correction is unavailable. Set GNANI_API_KEY on the Retlex server.', 503);
  if (request.headers.get('content-type') !== 'audio/wav' || !request.body) {
    return errorResponse('Record the product again to send a WAV clip.', 415);
  }
  if (Number(request.headers.get('content-length')) > MAX_WAV_BYTES) {
    return errorResponse('The recording is too long. Hold the card to try a shorter clip.', 413);
  }

  const bytes = new Uint8Array(MAX_WAV_BYTES);
  const reader = request.body.getReader();
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        return errorResponse('The recording is too long. Hold the card to try a shorter clip.', 413);
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch {
    return errorResponse('Could not read the recording. Hold the card to retry.', 400);
  } finally {
    reader.releaseLock();
  }

  const audio = bytes.subarray(0, length);
  if (!validWav(audio)) return errorResponse('Invalid or too short recording. Hold the card and repeat the product name.', 400);

  const shopId = request.headers.get('x-retlex-shop');
  const access = await authorize(request, shopId);
  if (access instanceof Response) return access;

  const form = new FormData();
  form.set('audio_file', new Blob([audio], { type: 'audio/wav' }), 'correction.wav');
  form.set('model', 'prisma-v3.0');
  form.set('language_code', 'hi-IN,en-IN');
  form.set('format', 'codemix');

  try {
    const encoded = request.headers.get('x-retlex-terms') || '%5B%5D';
    if (encoded.length > 5000) throw new Error();
    const terms = JSON.parse(decodeURIComponent(encoded));
    if (!Array.isArray(terms) || terms.length > 200 || terms.some(t => typeof t !== 'string' || !t.trim() || t.length > 80)) throw new Error();
    if (terms.length) form.set('keyterms', JSON.stringify(terms));
  } catch {
    return errorResponse('Invalid catalog hints.', 400);
  }

  const timeout = AbortSignal.timeout(12_000);
  try {
    const upstream = await fetch(GNANI_STT_URL, {
      method: 'POST',
      headers: { 'X-API-Key-ID': apiKey },
      body: form,
      signal: AbortSignal.any([timeout, request.signal]),
      redirect: 'error',
    });
    if (upstream.status === 429) return errorResponse('Voice correction is busy. Wait a moment, then hold the card to retry.', 429);
    if (upstream.status === 504) return errorResponse('Voice correction timed out. Hold the card to retry.', 504);
    if (!upstream.ok) return errorResponse('Voice correction is unavailable. Hold the card to retry.', 502);

    const result = await upstream.json();
    if (result?.success !== true || typeof result.transcript !== 'string' || result.truncated) {
      return errorResponse('Could not transcribe the recording. Hold the card to retry.', 502);
    }
    return Response.json({ transcript: result.transcript.trim() });
  } catch {
    return timeout.aborted
      ? errorResponse('Voice correction timed out. Hold the card to retry.', 504)
      : errorResponse('Could not transcribe the recording. Hold the card to retry.', 502);
  }
}
