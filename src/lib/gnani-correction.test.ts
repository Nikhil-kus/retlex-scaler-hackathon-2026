import { serverAuth, serverDb } from './server-db';
import { catalogKeyterms } from './correction-headers';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { POST } from '../app/api/voice/correction/route';
import { startCorrectionRecording } from './correction-recording';

const claims = { sub: 'fixture', aud: 'retlex-ai', iss: 'https://securetoken.google.com/retlex-ai', shopId: 'test' };
const fixtureToken = 'fixture.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
function upload(body: ArrayBuffer, site = 'same-origin') {
  return new Request('http://localhost/api/voice/correction', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav', 'Sec-Fetch-Site': site, Authorization: 'Bearer ' + fixtureToken, 'X-Retlex-Shop': 'test', 'X-Retlex-Terms': '%5B%22Jeera%22%5D' },
    body,
  });
}

function identityResponse() {
  return Response.json({ users: [{ localId: 'fixture', customAttributes: JSON.stringify({ shopId: 'test' }) }] });
}

function wavFixture() {
  const bytes = Buffer.alloc(44 + 6400);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24);
  bytes.writeUInt32LE(32_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  return Uint8Array.from(bytes).buffer;
}

async function withKey(t: TestContext, key?: string) {
  t.mock.method(serverAuth(), 'verifyIdToken', async () => ({ ...claims, uid: 'fixture' }));
  const store = await serverDb();
  {
    t.mock.method(store, 'collection', () => ({
      doc: () => ({ get: async () => ({ data: () => ({ ownerUid: 'fixture' }) }) }),
    }) as unknown as ReturnType<typeof store.collection>);
  }

  const previous = process.env.GNANI_API_KEY;
  if (key) process.env.GNANI_API_KEY = key;
  else delete process.env.GNANI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.GNANI_API_KEY;
    else process.env.GNANI_API_KEY = previous;
  });
}

test('WAV capture flushes once, closes the microphone, and sends the documented Gnani request', async t => {
  const original = new Map<string, PropertyDescriptor | undefined>();
  let stops = 0;
  let closes = 0;
  let flushes = 0;
  const workletRef: { current?: Worklet } = {};
  class Worklet {
    constructor() { workletRef.current = this; }
    port = {
      onmessage: undefined as ((event: { data: { audio?: Float32Array; flushed?: boolean } }) => void) | undefined,
      postMessage: (command: string) => {
        assert.equal(command, 'flush');
        flushes++;
        queueMicrotask(() => {
          const samples = new Float32Array(3200);
          samples[0] = 1;
          this.port.onmessage?.({ data: { audio: samples } });
          this.port.onmessage?.({ data: { flushed: true } });
        });
      },
      close() {},
    };
    connect() {}
  }
  const globals = {
    AudioContext: class {
      sampleRate = 16_000;
      state = 'running';
      destination = {};
      audioWorklet = { async addModule(path: string) { assert.equal(path, '/voice/vosk-capture.js'); } };
      async resume() {}
      async close() { closes++; }
      createMediaStreamSource() { return { connect() {} }; }
    },
    AudioWorkletNode: Worklet,
    navigator: { mediaDevices: { async getUserMedia() {
      return { getTracks: () => [{ stop() { stops++; }, addEventListener() {} }] };
    } } },
  };
  for (const [name, value] of Object.entries(globals)) {
    original.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const recording = startCorrectionRecording();
  t.after(recording.abort);
  await new Promise(resolve => setImmediate(resolve));
  recording.stop();
  recording.stop();
  const audio = await recording.audio;
  assert(audio);
  assert.equal(new DataView(audio).getInt16(44, true), 32767);
  assert.deepEqual({ flushes, stops, closes }, { flushes: 1, stops: 1, closes: 1 });

  const segmented = startCorrectionRecording(true);
  await segmented.initialized;
  const feed = (samples: number, value: number) => workletRef.current!.port.onmessage?.({
    data: { audio: new Float32Array(samples).fill(value) },
  });
  segmented.markStart();
  feed(3200, 0.5);
  const first = segmented.takeClip();
  assert(first);
  segmented.markStart();
  feed(4000, -0.5);
  const second = segmented.takeClip();
  assert(second);
  assert.equal(first.byteLength, 44 + 6400);
  assert.equal(second.byteLength, 44 + 8000);
  assert.equal(new DataView(second).getInt16(44, true), -16383);
  segmented.markStart();
  feed(16_000 * 13, 0.1);
  assert.equal(segmented.takeClip(), null, 'discard oversize audio instead of sending a truncated product');
  segmented.abort();
  assert.equal(await segmented.audio, null);
  assert.deepEqual({ stops, closes }, { stops: 2, closes: 2 });

  await withKey(t, 'test-key');
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url.startsWith('https://identitytoolkit.googleapis.com/')) return identityResponse();
    assert.equal(url, 'https://api.vachana.ai/stt/v3');
    assert.equal(options.method, 'POST');
    assert.deepEqual(options.headers, { 'X-API-Key-ID': 'test-key' });
    assert.equal(options.redirect, 'error');
    const form = options.body as FormData;
    assert.equal(form.get('model'), 'prisma-v3.0');
    assert.equal(form.get('language_code'), 'hi-IN,en-IN');
    assert.equal(form.get('format'), 'codemix');
    assert.equal(form.get('keyterms'), '["Jeera"]');
    const file = form.get('audio_file') as File;
    assert.equal(file.name, 'correction.wav');
    assert.equal(file.type, 'audio/wav');
    assert.deepEqual(await file.arrayBuffer(), audio);
    return Response.json({ success: true, transcript: '  Lux साबुन  ' });
  });
  const result = await POST(upload(audio));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { transcript: 'Lux साबुन' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('missing key stops before a provider request', async t => {
  await withKey(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
  assert.equal((await POST(upload(wavFixture()))).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test('rejects cross-site, malformed and oversized audio before calling Gnani', async t => {
  await withKey(t, 'test-key');
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
  assert.equal((await POST(upload(wavFixture(), 'cross-site'))).status, 403);
  assert.equal((await POST(upload(new ArrayBuffer(4000)))).status, 400);
  assert.equal((await POST(upload(new ArrayBuffer(384_045)))).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test('provider errors are sanitized and truncated transcripts cannot reach matching', async t => {
  await withKey(t, 'test-key');
  for (const [upstream, expected] of [
    [new Response('private provider error', { status: 401 }), 502],
    [new Response(null, { status: 429 }), 429],
    [new Response(null, { status: 504 }), 504],
    [Response.json({ success: true, transcript: 'partial', truncated: true }), 502],
  ] as const) {
    const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => url.startsWith('https://identitytoolkit.googleapis.com/') ? identityResponse() : upstream);
    const response = await POST(upload(wavFixture()));
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private provider error|test-key|partial/);
    fetch.mock.restore();
  }
});

test('local deadline aborts a stalled provider request', async t => {
  await withKey(t, 'test-key');
  const timeout = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
  t.mock.method(globalThis, 'fetch', (_url: string, options: RequestInit) => {
    if (_url.startsWith('https://identitytoolkit.googleapis.com/')) return Promise.resolve(identityResponse());
    const signal = options.signal!;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      timeout.abort();
    });
  });
  assert.equal((await POST(upload(wavFixture()))).status, 504);
});

test('signed-out and wrong-shop requests cannot reach the paid provider', async t => {
  await withKey(t, 'test-key');
  const lookup = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /^https:\/\/identitytoolkit\.googleapis\.com\//);
    return identityResponse();
  });
  const anonymous = upload(wavFixture());
  anonymous.headers.delete('authorization');
  assert.equal((await POST(anonymous)).status, 401);
  assert.equal(lookup.mock.callCount(), 0);
  const other = upload(wavFixture());
  other.headers.set('x-retlex-shop', 'another-shop');
  assert.equal((await POST(other)).status, 403);
  assert.equal(lookup.mock.callCount(), 0);
});

test('catalog hints are bounded, prioritize current-shop candidates, and exclude foreign aliases', () => {
  const products = Array.from({ length: 500 }, (_, n) => ({ id: String(n), shopId: 'one', name: 'Name ' + n,
    localName: 'Local ' + n, brand: 'Brand', localAliases: ['Alias ' + n] }));
  const foreign = { id: 'other', shopId: 'other', name: 'Foreign' };
  const terms = catalogKeyterms('one', [foreign, ...products], [foreign, products[499]]);
  assert.equal(terms[0], 'Name 499');
  assert(terms.includes('Alias 499'));
  assert(!terms.includes('Foreign'));
  assert(terms.length <= 200);
  assert(encodeURIComponent(JSON.stringify(terms)).length <= 5000);
});
