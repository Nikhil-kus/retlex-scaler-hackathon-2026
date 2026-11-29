import { startAutomaticReview } from './automatic-review';
import { lookupRecipe } from './recipes/engine';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget } from 'typescript';
import { parseVoiceItems } from './voice-parser';
import { createVoiceProductMatcher, normalizeVoiceName, voiceQuantityForProduct } from './voice-product-matcher';
import { canCorrectProductByVoice } from './voice-review';
import { demoCatalog } from './demo/catalog';

// Exercise the actual page handlers with browser recognition events under our control.
const source = readFileSync('src/components/pages/BillingWorkspace.tsx', 'utf8');
const compile = (start: string, end: string) => transpileModule(
  source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start))),
  { compilerOptions: { target: ScriptTarget.ES2022 } },
).outputText;

function setup() {
  let now = 0;
  let nextTimer = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const advance = (ms: number) => {
    now += ms;
    for (const [id, timer] of timers) {
      if (timer.at <= now) { timers.delete(id); timer.callback(); }
    }
  };
  const unchanged = { name: 'Existing', productId: 'existing', quantity: 1 };
  const original = { name: 'wrong name', productId: null, price: 0, quantity: 3, unit: 'pc', parsedQty: 3, parsedUnit: 'pc', hasExplicitQty: true };
  const scope: any = {
    demo: false, speechLanguage: 'hi-IN',
    lookupRecipe,
    setRecipeRequest: (value: unknown) => { scope.recipeRequest = value; },
    releaseTimerRef: { current: null },
    setTimeout: (callback: () => void, ms: number) => {
      const id = ++nextTimer;
      timers.set(id, { at: now + ms, callback });
      return id;
    },
    clearTimeout: (id: number) => timers.delete(id),
    reviewItems: [unchanged, original],
    recognitionRef: { current: null }, correctionRef: { current: null }, isListeningRef: { current: false },
    voiceEngine: { engine: 'browser' },
    heldInputRef: { current: null }, baseReviewItemsRef: { current: [] },
    itemOverridesRef: { current: {} }, globalTranscriptRef: { current: '' },
    currentBreathRef: { current: '' }, matchCacheRef: { current: new Map() },
    voiceMatcherRef: { current: createVoiceProductMatcher([{ id: 'lux', name: 'Lux Soap', price: 20, baseUnit: 'pc' }]) },
    _isDebug: false, parseVoiceItems, voiceQuantityForProduct, canCorrectProductByVoice, normalizeVoiceName,
    initialShop: { id: 'test' }, pendingRequests: { current: new Set() }, automaticRef: { current: null }, voicePrefsCache: { get: () => null },
    startAutomaticReview: (...args: Parameters<typeof startAutomaticReview>) => {
      const review = startAutomaticReview(args[0], args[1], args[2], args[3], args[4], {
        initialized: Promise.resolve(), audio: Promise.resolve(null), stop() {}, abort() {},
        track: () => undefined, markStart() {}, takeClip: () => audio,
      });
      return { ...review, start: (begin: () => void) => begin() };
    }, correctionHeaders: async () => ({ "Content-Type": "audio/wav" }), catalog: [], shop: { id: "test" }, openSuggestionIdxRef: { current: null },
    getSuggestions: () => ({ brandVariants: [], sizeVariants: [] }),
    useEffect: (effect: () => () => void) => { scope.cleanup = effect(); },
  };
  for (const name of ['setCorrectingItemIdx', 'setVoiceMessage', 'setFinalTranscript', 'setSelectedBrandPerItem', 'setOpenSuggestionIdx', 'setIsListening', 'setMode', 'setIsReviewing', 'setPerfStats']) {
    scope[name] = (value: any) => { scope[name + 'Value'] = value; };
  }
  scope.setReviewItems = (update: any) => { scope.reviewItems = typeof update === 'function' ? update(scope.reviewItems) : update; };
  const listeners: Record<string, (event?: any) => void> = {};
  const surface = { addEventListener: (name: string, fn: any) => { listeners[name] = fn; }, removeEventListener: () => {} };
  class Recognition {
    starts = 0; stops = 0; aborts = 0;
    start() { this.starts++; }
    stop() { this.stops++; }
    abort() { this.aborts++; }
  }
  scope.window = { ...surface, SpeechRecognition: Recognition };
  scope.document = { ...surface, hidden: false };
  const audio = new ArrayBuffer(5000);
  const uploads: RequestInit[] = [];
  const recordings: Array<{ stops: number; aborts: number }> = [];
  scope.startCorrectionRecording = () => {
    const { promise, resolve } = Promise.withResolvers<ArrayBuffer | null>();
    const capture = {
      audio: promise, stops: 0, aborts: 0,
      stop() { this.stops++; resolve(audio); },
      abort() { this.aborts++; resolve(null); },
    };
    recordings.push(capture);
    return capture;
  };
  scope.fetch = async (path: string, options: RequestInit) => {
    assert.equal(path, '/api/voice/correction');
    assert.equal(options.body, audio);
    uploads.push(options);
    return Response.json({ transcript: 'lux soap' });
  };
  scope.merchantFetch = (url: string, options?: RequestInit) => scope.fetch(url, options);
  // Use the production merger, including overlap detection, rather than a join stub.
  scope.mergeOverlappingStrings = new Function('scope', `with(scope) {
    ${compile('const getLevenshteinDistance =', 'export default function BillingPage(')}
    ${compile('  const areWordsSimilar =', '  const recalculateQtyAndUnit =')}
    return mergeOverlappingStrings;
  }`)(scope);
  scope.processVoiceTextToItems = new Function('scope', `with(scope) { ${compile('  const processVoiceTextToItems =', '  const getSuggestions =')} return processVoiceTextToItems; }`)(scope);
  const handlers = new Function('scope', `with(scope) { ${compile('  const startCorrection =', '  const router =')} return { holdToSpeak }; }`)(scope);
  const card = handlers.holdToSpeak(1);
  const main = handlers.holdToSpeak();
  const pointer = (id = 1, interactive = false) => ({
    isPrimary: true, button: 0, pointerId: id, preventDefault() {},
    currentTarget: { setPointerCapture() {} }, target: { closest: () => interactive },
  });
  const speak = (text: string) => scope.recognitionRef.current.onresult({ results: [{ 0: { transcript: text }, isFinal: true }] });
  const settled = () => new Promise(resolve => setImmediate(resolve));
  const correct = async () => {
    card.onPointerDown(pointer());
    card.onPointerUp(pointer());
    advance(500);
    await settled();
  };
  return { scope, card, main, pointer, speak, listeners, unchanged, original, advance, uploads, recordings, settled, correct };
}

test('the demo uses the original hold-to-speak browser recognition with its selected locale', () => {
  const h = setup();
  h.scope.demo = true;
  h.scope.speechLanguage = 'en-IN';
  h.scope.reviewItems = [];
  h.main.onPointerDown(h.pointer());
  const recognition = h.scope.recognitionRef.current;
  assert.equal(recognition.lang, 'en-IN');
  assert.equal(recognition.continuous, true);
  assert.equal(recognition.interimResults, true);
  recognition.onend();
  assert.equal(recognition.starts, 2);
  h.speak('three lux soap');
  assert.equal(h.scope.reviewItems[0].productId, 'lux');
  assert.equal(h.scope.reviewItems[0].quantity, 3);
  assert.equal(h.uploads.length, 0);
  recognition.onerror({ error: 'network' });
  assert.match(h.scope.setVoiceMessageValue, /offline Hindi model/);
  assert.equal(h.scope.isListeningRef.current, false);
});

test('the original recognition handler maps Hindi, English and Hinglish transcripts to the demo catalogue', () => {
  const commands = [
    { language: 'hi-IN', text: 'दो किलो चावल', productId: 'rice', quantity: 2 },
    { language: 'en-IN', text: 'one Amul milk', productId: 'milk', quantity: 1 },
    { language: 'hi-IN', text: 'do Parle G', productId: 'parle', quantity: 2 },
  ];
  for (const command of commands) {
    const h = setup();
    h.scope.demo = true;
    h.scope.speechLanguage = command.language;
    h.scope.catalog = demoCatalog;
    h.scope.voiceMatcherRef.current = createVoiceProductMatcher(demoCatalog);
    h.scope.reviewItems = [];
    h.main.onPointerDown(h.pointer());
    h.speak(command.text);
    assert.equal(h.scope.reviewItems[0]?.productId, command.productId, command.text);
    assert.equal(h.scope.reviewItems[0]?.quantity, command.quantity, command.text);
    assert.equal(h.uploads.length, 0);
  }
});

test('recipe speech removes provisional cards, deduplicates repeated events, and makes zero correction uploads', async () => {
  for (const text of ['Poha recipe list', 'Chhole banane ka samaan batao', '10 logon ke liye pav bhaji', 'अज्ञात सामग्री']) {
    const h = setup();
    h.main.onPointerDown(h.pointer());
    const rec = h.scope.recognitionRef.current;
    rec.onspeechstart();
    h.speak('poha'); // interim-like product result before the recipe cue arrives
    h.speak(text);
    h.speak(text);
    rec.onspeechend();
    assert.equal(h.scope.recipeRequest.lookup.intent, 'RECIPE_LOOKUP');
    assert.deepEqual(h.scope.reviewItems, [h.unchanged, h.original]);
    h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); await h.settled();
    assert.equal(h.uploads.length, 0);
    assert.deepEqual(h.scope.reviewItems, [h.unchanged, h.original]);
  }
});

test('genuine unrecognized audio corrected to a recipe opens ingredients with one upload and no product', async () => {
  const h = setup();
  h.scope.reviewItems = [];
  let uploads = 0;
  h.scope.fetch = async () => { uploads++; return Response.json({ transcript: 'Poha recipe list' }); };
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart(); rec.onspeechend();
  h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); await h.settled();
  assert.equal(uploads, 1);
  assert.equal(h.scope.recipeRequest.lookup.candidates[0].id, 'poha');
  assert.deepEqual(h.scope.reviewItems, []);
});

test('Vosk can use the existing billing flow when browser recognition is unavailable', () => {
  const h = setup();
  const offline = { starts: 0, stops: 0, aborts: 0,
    start() { this.starts++; }, stop() { this.stops++; }, abort() { this.aborts++; } };
  h.scope.window.SpeechRecognition = undefined;
  h.scope.voiceMatcherRef.current = createVoiceProductMatcher([
    { id: 'lux', name: 'Lux Soap', localName: 'लक्स साबुन', price: 20, baseUnit: 'pc' },
  ]);
  h.scope.voiceEngine = { engine: 'vosk', resources: { model: { ready: true } },
    grammar: { productPhrases: 1 }, createRecognition: () => offline };
  h.main.onPointerDown(h.pointer());
  assert.equal(h.scope.recognitionRef.current, offline);
  assert.equal(offline.starts, 1);
  h.speak('लक्स साबुन दो पीस');
  assert.equal(h.scope.reviewItems.at(-1).productId, 'lux');
  assert.equal(h.scope.reviewItems.at(-1).quantity, 2);
  h.main.onPointerUp(h.pointer());
  h.advance(500);
  assert.equal(offline.stops, 1);
  h.scope.recognitionRef.current.onend();
  assert.equal(h.scope.recognitionRef.current, null);
  assert.equal(h.recordings.length, 0);
  assert.equal(h.uploads.length, 0);
});

test('an unprepared or unsupported Vosk catalog cannot start an order session', () => {
  const h = setup();
  h.scope.voiceEngine = { engine: 'vosk', resources: null, grammar: null };
  h.main.onPointerDown(h.pointer());
  assert.equal(h.scope.recognitionRef.current, null);
  assert.equal(h.scope.heldInputRef.current, null);
  assert.match(h.scope.setVoiceMessageValue, /Prepare Vosk/);
});

test('release stops the main microphone and a delayed permission grant cannot reopen it', () => {
  const h = setup();
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  assert.equal(rec.starts, 1);
  h.main.onPointerUp(h.pointer(2));
  assert.equal(rec.stops, 0);
  h.main.onPointerUp(h.pointer());
  h.main.onLostPointerCapture(h.pointer());
  h.listeners.pointerup(h.pointer());
  h.advance(499);
  assert.equal(rec.stops, 0);
  h.advance(1);
  assert.equal(rec.stops, 1);
  rec.onstart();
  assert.equal(rec.aborts, 1);
  rec.onend();
  assert.equal(rec.starts, 1);
  assert.equal(h.scope.recognitionRef.current, null);
  assert.equal(h.recordings.length, 0);
  assert.equal(h.uploads.length, 0);
});

test('card correction waits for release, uploads once, and replaces only that item', async () => {
  const h = setup();
  h.scope.voiceEngine = { engine: 'vosk', resources: null };
  h.scope.window.SpeechRecognition = undefined;
  const { promise, resolve } = Promise.withResolvers<Response>();
  const fetch = h.scope.fetch;
  h.scope.fetch = async (path: string, options: RequestInit) => {
    await fetch(path, options);
    return promise;
  };
  h.card.onPointerDown(h.pointer());
  assert.equal(h.scope.recognitionRef.current, null);
  assert.equal(h.scope.setIsListeningValue, true);
  assert.equal(h.scope.reviewItems[1], h.original);
  assert.equal(h.uploads.length, 0);
  h.card.onPointerUp(h.pointer());
  h.advance(499);
  assert.equal(h.recordings[0].stops, 0);
  h.advance(1);
  await h.settled();
  assert.equal(h.scope.setIsListeningValue, false);
  assert.equal(h.scope.setCorrectingItemIdxValue, 1);
  h.card.onPointerDown(h.pointer(2));
  h.main.onPointerDown(h.pointer(3));
  assert.equal(h.recordings.length, 1);
  assert.equal(h.uploads.length, 1);
  assert.equal(h.scope.reviewItems[1], h.original);
  resolve(Response.json({ transcript: 'lux soap' }));
  await h.settled();
  assert.equal(h.scope.reviewItems.length, 2);
  assert.equal(h.scope.reviewItems[0], h.unchanged);
  assert.equal(h.scope.reviewItems[1].productId, 'lux');
  assert.equal(h.scope.reviewItems[1].quantity, 3);
  assert.equal(h.scope.reviewItems[1].price, 20);
  assert.equal(h.scope.setCorrectingItemIdxValue, null);
});

test('correction accepts English, Hindi and Hinglish transcripts from Prisma', async () => {
  for (const [phrase, quantity] of [['Lux Soap', 3], ['लक्स साबुन', 3], ['दो Lux साबुन', 2]]) {
    const h = setup();
    h.scope.voiceMatcherRef.current = createVoiceProductMatcher([
      { id: 'lux', name: 'Lux Soap', localName: 'लक्स साबुन', price: 20, baseUnit: 'pc' },
      { id: 'lax', name: 'Lax Soap', localName: 'लैक्स साबुन', price: 22, baseUnit: 'pc' },
    ]);
    h.scope.fetch = async () => Response.json({ transcript: phrase });
    await h.correct();
    assert.equal(h.scope.reviewItems[1].productId, 'lux', String(phrase));
    assert.equal(h.scope.reviewItems[1].quantity, quantity, String(phrase));
  }
});

test('API failure, silence, multiple items and no match preserve the card and allow repeated attempts', async () => {
  const h = setup();
  for (const response of [
    Response.json({ error: 'Hold the card to retry.' }, { status: 502 }),
    ...['', 'lux soap and mystery widget', 'mystery widget'].map(transcript => Response.json({ transcript })),
  ]) {
    h.scope.fetch = async () => response;
    await h.correct();
    assert.equal(h.scope.reviewItems[1], h.original);
    assert.equal(h.scope.correctionRef.current, null);
  }
  h.scope.fetch = async () => Response.json({ transcript: '2 lux soap' });
  await h.correct();
  assert.equal(h.recordings.length, 5);
  assert.equal(h.scope.reviewItems[1].quantity, 2);
});

test('a late transcription cannot overwrite a deleted card', async () => {
  const h = setup();
  const { promise, resolve } = Promise.withResolvers<Response>();
  h.scope.fetch = async () => promise;
  h.card.onPointerDown(h.pointer());
  h.card.onPointerUp(h.pointer());
  h.advance(500);
  await h.settled();
  const other = { name: 'Another product' };
  h.scope.reviewItems[1] = other;
  resolve(Response.json({ transcript: 'lux soap' }));
  await h.settled();
  assert.equal(h.scope.reviewItems[1], other);
});

test('cancellation, capture loss, backgrounding and unmount cancel the correction without uploading', async () => {
  for (const action of ['onPointerCancel', 'onLostPointerCapture', 'blur', 'visibilitychange', 'cleanup']) {
    const h = setup();
    h.card.onPointerDown(h.pointer());
    const rec = h.recordings[0];
    if (action in h.card) h.card[action](h.pointer());
    else if (action === 'cleanup') h.scope.cleanup();
    else { h.scope.document.hidden = true; h.listeners[action](); }
    await h.settled();
    assert.equal(rec.aborts, 1, action);
    assert.equal(h.uploads.length, 0, action);
  }
});

test('controls inside the card do not open the mic; keyboard hold stops on key release', () => {
  const h = setup();
  h.card.onPointerDown(h.pointer(1, true));
  assert.equal(h.scope.recognitionRef.current, null);
  const element = {};
  const key = { key: ' ', target: element, currentTarget: element, preventDefault() {}, repeat: false };
  h.main.onKeyDown(key);
  const rec = h.scope.recognitionRef.current;
  h.main.onKeyDown({ ...key, repeat: true });
  assert.equal(rec.starts, 1);
  h.main.onKeyUp(key);
  assert.equal(rec.stops, 0);
  h.advance(500);
  assert.equal(rec.stops, 1);
});

test('backgrounding and unmount cancel a pending delayed stop', () => {
  for (const action of ['blur', 'cleanup']) {
    const h = setup();
    h.main.onPointerDown(h.pointer());
    const rec = h.scope.recognitionRef.current;
    h.main.onPointerUp(h.pointer());
    if (action === 'cleanup') h.scope.cleanup();
    else h.listeners.blur();
    assert.equal(rec.stops + rec.aborts, 1);
    h.advance(500);
    assert.equal(rec.stops + rec.aborts, 1);
  }
});

test('recognition may restart within the release grace period but never after it', () => {
  const h = setup();
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  h.main.onPointerUp(h.pointer());
  h.advance(250);
  rec.onend();
  assert.equal(rec.starts, 2);
  h.advance(250);
  assert.equal(rec.stops, 1);
  rec.onend();
  assert.equal(rec.starts, 2);
});

test('recognized names awaiting brand or size choices never activate card correction', () => {
  const matcher = createVoiceProductMatcher([
    { id: 'lux', name: 'Lux Soap', baseUnit: 'pc', packetWeight: 100, packetUnit: 'g' },
    { id: 'nirma', name: 'Nirma Soap', baseUnit: 'pc', packetWeight: 100, packetUnit: 'g' },
  ]);
  for (const request of [{ name: 'soap' }, { name: 'lux soap', quantity: 150, unit: 'g' }]) {
    const decision = matcher.match(request);
    assert.equal(decision.product, null);
    const item = { productId: null, confidence: decision.confidence, matchReason: decision.reason, matchCandidateDetails: decision.candidates };
    assert.equal(canCorrectProductByVoice(item), false);
    const h = setup();
    h.scope.reviewItems[1] = item;
    h.card.onPointerDown(h.pointer());
    assert.equal(h.recordings.length, 0);
    const element = {};
    h.card.onKeyDown({ key: ' ', target: element, currentTarget: element, preventDefault() {}, repeat: false });
    assert.equal(h.recordings.length, 0);
  }
});

test('voice correction is available for missing or low-confidence identity, not a confident selection', () => {
  assert.equal(canCorrectProductByVoice({ productId: 'lux', confidence: 'high' }), false);
  assert.equal(canCorrectProductByVoice({ productId: 'lux', confidence: 'low' }), true);
  assert.equal(canCorrectProductByVoice({ productId: null, confidence: 'low', matchCandidateDetails: [] }), true);
  assert.equal(canCorrectProductByVoice({ productId: null, matchReason: 'Choose the brand or pack size' }), false);
});

function orderSetup() {
  const h = setup();
  h.scope.reviewItems = [];
  h.scope.voiceMatcherRef.current = createVoiceProductMatcher([
    { id: 'gud', name: 'Jaggery', localName: 'गुड़', baseUnit: 'kg' },
    { id: 'salt', name: 'Salt', localName: 'नमक', baseUnit: 'pc' },
    { id: 'rice', name: 'Rice', localName: 'चावल', baseUnit: 'kg' },
    { id: 'tea', name: 'Tea', localName: 'चाय पत्ती', baseUnit: 'kg' },
    { id: 'dal', name: 'Toor Dal', localName: 'तुवर दाल', baseUnit: 'kg' },
    { id: 'chana', name: 'Kabuli Chana Khula', localName: 'काबुली चना खुला', baseUnit: 'kg' },
  ]);
  h.main.onPointerDown(h.pointer());
  const emit = (texts: string[], isFinal = true) => h.scope.recognitionRef.current.onresult({
    resultIndex: 0,
    results: texts.map(transcript => ({ 0: { transcript }, isFinal })),
  });
  return { ...h, emit };
}

test('Hindi product and quantity fragments stay together without losing decimal weights', () => {
  for (const [name, quantityText, id, quantity, unit] of [
    ['गुड़', 'आधा किलो', 'gud', 0.5, 'kg'],
    ['गुड़', 'ढाई किलो', 'gud', 2.5, 'kg'],
    ['गुड़', '2.5 किलो', 'gud', 2.5, 'kg'],
    ['नमक', 'तीन पैकेट', 'salt', 3, 'pc'],
  ] as const) {
    const h = orderSetup();
    h.emit(['', name], false);
    h.emit(['', name, quantityText]);
    assert.equal(h.scope.reviewItems.length, 1);
    assert.equal(h.scope.reviewItems[0].productId, id);
    assert.equal(h.scope.reviewItems[0].quantity, quantity);
    assert.equal(h.scope.reviewItems[0].unit, unit);
  }
});

test('unexpected recognized words are retained without an invented product separator', () => {
  for (const [name, rest, quantity] of [
    ['गुड़', 'अच्छा आधा किलो', 0.5],
    ['गुड़', 'बुलेट ढाई किलो', 2.5],
  ] as const) {
    const h = orderSetup();
    h.emit([name, rest]);
    assert.equal(h.scope.setFinalTranscriptValue, `${name} ${rest}`);
    assert.equal(h.scope.reviewItems.length, 1);
    assert.equal(h.scope.reviewItems[0].parsedQty, quantity);
  }
});

test('growing Android hypotheses converge to one sentence rather than multiplying orders', () => {
  const h = orderSetup();
  const hypotheses = [
    'चावल', 'चावल 2', 'चावल 2 किलो', 'चावल 2 किलो',
    'चावल 2 किलो चाय', 'चावल 2 किलो चाय पत्ती',
    'चावल 2 किलो चाय पत्ती 500', 'चावल 2 किलो चाय पत्ती 500 ग्राम',
    'चावल 2 किलो चाय पत्ती 500 ग्राम',
    'चावल 2 किलो चाय पत्ती 500 ग्राम तुवर',
    'चावल 2 किलो चाय पत्ती 500 ग्राम तुवर दाल',
    'चावल 2 किलो चाय पत्ती 500 ग्राम तुवर दाल 2 किलो',
  ];
  for (let i = 0; i < hypotheses.length; i++) {
    h.emit(hypotheses.slice(0, i + 1), i === hypotheses.length - 1);
    assert.equal(h.scope.setFinalTranscriptValue, hypotheses[i]);
  }
  assert.deepEqual(h.scope.reviewItems.map((item: any) => [item.productId, item.quantity]),
    [['rice', 2], ['tea', 0.5], ['dal', 2]]);
  h.emit(hypotheses);
  assert.equal(h.scope.reviewItems.length, 3);
});

test('overlap survives recognition restart; later interim updates replace the same result', () => {
  const h = orderSetup();
  h.emit(['चावल 2 किलो']);
  h.scope.recognitionRef.current.onend();
  h.emit(['चावल 2 किलो चाय पत्ती'], false);
  h.emit(['चावल 2 किलो चाय पत्ती 500 ग्राम']);
  assert.equal(h.scope.setFinalTranscriptValue, 'चावल 2 किलो चाय पत्ती 500 ग्राम');
  assert.equal(h.scope.reviewItems.length, 2);
  h.main.onPointerUp(h.pointer());
  h.advance(500);
  h.scope.recognitionRef.current.onend();
  assert.equal(h.scope.globalTranscriptRef.current, 'चावल 2 किलो चाय पत्ती 500 ग्राम');
});

test('quantity continuation survives recognition restart and explicit product separators still work', () => {
  const h = orderSetup();
  h.emit(['गुड़']);
  h.scope.recognitionRef.current.onend();
  h.emit(['आधा किलो']);
  assert.equal(h.scope.reviewItems.length, 1);
  assert.equal(h.scope.reviewItems[0].quantity, 0.5);
  const multiple = orderSetup();
  multiple.emit(['गुड़ आधा किलो', 'और नमक तीन पैकेट']);
  assert.deepEqual(multiple.scope.reviewItems.map((item: any) => [item.productId, item.quantity]),
    [['gud', 0.5], ['salt', 3]]);
});

test('catalogue-supported short Hindi vowel revisions reconcile without duplicated names', () => {
  for (const fragments of [['नमक', 'नामक तीन पैकेट'], ['नामक', 'नमक तीन पैकेट']]) {
    const h = orderSetup();
    h.emit(fragments);
    assert.equal(h.scope.setFinalTranscriptValue, 'नमक तीन पैकेट');
    assert.equal(h.scope.reviewItems.length, 1);
    assert.equal(h.scope.reviewItems[0].productId, 'salt');
    assert.equal(h.scope.reviewItems[0].quantity, 3);
  }
});

test('equivalent pulse-name revisions retain one product with the spoken quantity', () => {
  const h = orderSetup();
  h.emit(['चोला', 'छोले एक किलो']);
  assert.equal(h.scope.setFinalTranscriptValue, 'छोले एक किलो');
  assert.equal(h.scope.reviewItems.length, 1);
  assert.equal(h.scope.reviewItems[0].productId, 'chana');
  assert.equal(h.scope.reviewItems[0].quantity, 1);
});

test('matching quantity suffixes cannot erase a different short product name', () => {
  const h = orderSetup();
  const merge = h.scope.mergeOverlappingStrings;
  assert.equal(merge('गुड़ आधा किलो', 'अच्छा आधा किलो'), 'गुड़ आधा किलो अच्छा आधा किलो');
  assert.equal(merge('नमक', 'चमक तीन पैकेट'), 'नमक चमक तीन पैकेट');
  assert.equal(merge('चावल 2.5 किलो', 'चावल 3.5 किलो'), 'चावल 2.5 किलो चावल 3.5 किलो');
  h.emit(['अच्छा आधा किलो']);
  assert.equal(h.scope.reviewItems[0].productId, null);
  assert.equal(h.scope.reviewItems[0].parsedQty, 0.5);
});

test('saved defaults are consulted after recognition and do not change the transcript', () => {
  const h = orderSetup();
  h.scope.shop = { id: 'shop' };
  h.scope.catalog = [{ id: 'salt', name: 'Salt', localName: 'नमक', baseUnit: 'pc' }];
  h.scope.recalculateQtyAndUnit = voiceQuantityForProduct;
  const lookedUp: string[] = [];
  h.scope.voicePrefsCache = { get: (_shop: string, word: string) => {
    lookedUp.push(word);
    return { productId: 'salt' };
  } };
  h.emit(['गुड़ आधा किलो']);
  assert.equal(h.scope.setFinalTranscriptValue, 'गुड़ आधा किलो');
  assert.equal(h.scope.reviewItems[0].productId, 'gud');
  assert.ok(lookedUp.length > 0);
});

test('seven retail orders retain catalog identity, count and unit with zero provider uploads', async () => {
  for (const [phrase, name, quantity, unit] of [
    ['Ek kilo chhole', 'Chhole', 1, 'kg'], ['Paanch kilo jeera', 'Jeera', 5, 'kg'],
    ['Do packet sabudana', 'Sabudana', 2, 'pc'], ['Aadha kilo ajwain', 'Ajwain', 0.5, 'kg'],
    ['Ek packet hing', 'Hing', 1, 'pc'], ['Do kilo poha', 'Poha', 2, 'kg'], ['Ek kilo besan', 'Besan', 1, 'kg'],
  ] as const) {
    const h = setup();
    h.scope.voiceMatcherRef.current = createVoiceProductMatcher([{ id: name, name, baseUnit: unit, price: 10 }]);
    h.main.onPointerDown(h.pointer());
    const rec = h.scope.recognitionRef.current;
    rec.onspeechstart();
    h.speak(phrase);
    rec.onspeechend();
    h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend();
    await h.settled();
    const card = h.scope.reviewItems.at(-1);
    assert.deepEqual([card.productId, card.quantity, card.unit], [name, quantity, unit], phrase);
    assert.equal(h.uploads.length, 0);
  }
});

test('one original clip recovers one card, including repeated final notifications', async () => {
  const h = setup();
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart(); h.speak('zorbax'); h.speak('zorbax'); rec.onspeechend();
  const id = h.scope.reviewItems.at(-1).voiceId;
  h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); rec.onend();
  await h.settled();
  assert.equal(h.uploads.length, 1);
  assert.deepEqual(h.scope.reviewItems.map((i: import('firebase/firestore').DocumentData) => i.productId), ['existing', null, 'lux']);
  assert.equal(h.scope.reviewItems.at(-1).voiceId, id);
});

test('manual changes and deletion win while original audio is being transcribed', async () => {
  for (const remove of [false, true]) {
    const h = setup();
    const reply = Promise.withResolvers<Response>();
    h.scope.fetch = () => reply.promise;
    h.main.onPointerDown(h.pointer());
    const rec = h.scope.recognitionRef.current;
    rec.onspeechstart(); h.speak('zorbax'); rec.onspeechend();
    h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); await h.settled();
    if (remove) h.scope.reviewItems.pop();
    else Object.assign(h.scope.reviewItems.at(-1), { name: 'Manual choice', voiceRevision: undefined });
    reply.resolve(Response.json({ transcript: 'lux soap' })); await h.settled();
    assert.equal(h.scope.reviewItems.length, remove ? 2 : 3);
    if (!remove) assert.equal(h.scope.reviewItems.at(-1).name, 'Manual choice');
  }
});

test('speech boundary without Web Speech text produces an individually recoverable pending card', async () => {
  const h = setup();
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart(); rec.onspeechend();
  h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend();
  await h.settled();
  assert.equal(h.uploads.length, 1);
  assert.equal(h.scope.reviewItems.at(-1).productId, 'lux');
});

test('low browser confidence gates a catalog hit and leaves uncertainty visible after network failure', async () => {
  const h = setup();
  let calls = 0;
  h.scope.fetch = async () => { calls++; throw new Error('offline'); };
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart();
  rec.onresult({ results: [{ 0: { transcript: 'lux soap', confidence: 0.21 }, isFinal: true }] });
  rec.onspeechend();
  h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); await h.settled();
  const card = h.scope.reviewItems.at(-1);
  assert.equal(calls, 1);
  assert.equal(card.productId, null);
  assert.equal(card.needsMatchReview, true);
  assert.match(card.voiceStatus, /Could not identify/);
});

test('continuous speech sends only the unresolved interval and keeps the direct product and quantity', async () => {
  const h = setup();
  h.scope.reviewItems = [];
  h.scope.voiceMatcherRef.current = createVoiceProductMatcher([
    { id: 'jeera', name: 'Jeera', baseUnit: 'kg', price: 10 },
    { id: 'besan', name: 'Besan', baseUnit: 'kg', price: 10 },
  ]);
  h.scope.fetch = async (_path: string, options: RequestInit) => {
    h.uploads.push(options);
    return Response.json({ transcript: 'ek kilo besan' });
  };
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart(); h.speak('do kilo jeera'); rec.onspeechend();
  rec.onspeechstart();
  rec.onresult({ results: ['do kilo jeera', 'ek kilo zorbax'].map(transcript => ({ 0: { transcript }, isFinal: true })) });
  rec.onspeechend(); h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend();
  await h.settled();
  assert.equal(h.uploads.length, 1, JSON.stringify(h.scope.reviewItems.map((c: import('firebase/firestore').DocumentData) => [c.sourceRawText,c.spokenWord,c.parsedQty,c.parsedUnit])));
  assert.deepEqual(h.scope.reviewItems.map((c: import('firebase/firestore').DocumentData) => [c.productId, c.quantity]), [['jeera', 2], ['besan', 1]]);
});

test('a single clip containing two unknowns uses distinct quantities to reconcile reordered Gnani results', async () => {
  const h = setup();
  h.scope.reviewItems = [];
  h.scope.voiceMatcherRef.current = createVoiceProductMatcher([
    { id: 'jeera', name: 'Jeera', baseUnit: 'kg', price: 10 },
    { id: 'besan', name: 'Besan', baseUnit: 'kg', price: 10 },
  ]);
  let calls = 0;
  h.scope.fetch = async () => { calls++; return Response.json({ transcript: 'ek kilo besan aur do kilo jeera' }); };
  h.main.onPointerDown(h.pointer());
  const rec = h.scope.recognitionRef.current;
  rec.onspeechstart(); h.speak('do kilo zorbax aur ek kilo quux'); rec.onspeechend();
  h.main.onPointerUp(h.pointer()); h.advance(500); rec.onend(); await h.settled();
  assert.equal(calls, 1);
  assert.deepEqual(h.scope.reviewItems.map((c: import('firebase/firestore').DocumentData) => [c.productId, c.quantity]), [['jeera', 2], ['besan', 1]]);
});
