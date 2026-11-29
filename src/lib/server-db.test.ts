import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';

function harness(env: Record<string, string> = {}, browser = false) {
  const initialized: { projectId?: string; credential?: unknown }[] = [];
  const certificates: unknown[] = [];
  let adcCalls = 0;
  let app: unknown;
  const api = {
    applicationDefault: () => { adcCalls++; return 'adc-fixture'; },
    cert: (account: unknown) => { certificates.push(account); return 'certificate-fixture'; },
    getApps: () => app ? [app] : [],
    initializeApp: (options: typeof initialized[number], name: string) => {
      initialized.push(options); app = { name, options }; return app;
    },
  };
  const fixture = { exports: {} as { serverAuth: () => unknown; serverDb: () => Promise<unknown> } };
  const code = transpileModule(readFileSync('src/lib/server-db.ts', 'utf8'), {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText;
  const requireFixture = (name: string) => {
    if (name === 'firebase-admin/app') return api;
    if (name === 'firebase-admin/auth') return { getAuth: (value: unknown) => value };
    if (name === 'firebase-admin/firestore') return { getFirestore: (value: unknown) => value };
    throw new Error('Unexpected dependency');
  };
  new Function('require', 'module', 'exports', 'process', 'window', code)(
    requireFixture, fixture, fixture.exports, { env }, browser ? {} : undefined,
  );
  return { ...fixture.exports, initialized, certificates, adcCalls: () => adcCalls };
}

const account = {
  type: 'service_account', project_id: 'retlex-ai',
  client_email: 'fixture@retlex-ai.iam.gserviceaccount.com', private_key: 'test-only-not-a-key',
};
const production = { NODE_ENV: 'production', FIREBASE_ADMIN_PROJECT_ID: 'retlex-ai' };

test('production Admin configuration requires an explicit real project before credential use', () => {
  for (const project of ['', 'demo-retlex']) {
    const h = harness({ NODE_ENV: 'production', FIREBASE_ADMIN_PROJECT_ID: project });
    assert.throws(h.serverAuth, /explicit real FIREBASE_ADMIN_PROJECT_ID/);
    assert.equal(h.adcCalls(), 0); assert.equal(h.initialized.length, 0);
  }
});

test('server JSON credentials bind Auth and Firestore to the configured project and reuse the app', async () => {
  const h = harness({ ...production, FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(account) });
  assert.equal(h.serverAuth(), await h.serverDb());
  assert.deepEqual(h.initialized, [{ projectId: 'retlex-ai', credential: 'certificate-fixture' }]);
  assert.deepEqual(h.certificates, [{ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key }]);
  assert.equal(h.adcCalls(), 0);
});

test('malformed, incomplete and wrong-project credentials fail closed without disclosing their contents', () => {
  for (const value of ['sensitive-fixture-not-json', JSON.stringify(null), JSON.stringify({ ...account, project_id: 'other-project' }),
    JSON.stringify({ ...account, private_key: '' }), JSON.stringify({ ...account, type: 'authorized_user' })]) {
    const h = harness({ ...production, FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: value });
    assert.throws(h.serverAuth, error => {
      assert.equal((error as Error).message, 'Invalid Firebase Admin service-account configuration; check its format and project');
      assert(!(error as Error).message.includes(value)); return true;
    });
    assert.equal(h.initialized.length, 0); assert.equal(h.certificates.length, 0); assert.equal(h.adcCalls(), 0);
  }
});

test('configured production can retain application-default credentials without a JSON secret', () => {
  const h = harness(production); h.serverAuth();
  assert.equal(h.adcCalls(), 1);
  assert.deepEqual(h.initialized, [{ projectId: 'retlex-ai', credential: 'adc-fixture' }]);
});

test('emulators never use server credentials and cannot be enabled in production', () => {
  const env = { FIREBASE_ADMIN_PROJECT_ID: 'demo-retlex', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9198', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8188' };
  const valid = harness(env); valid.serverAuth(); assert.equal(valid.adcCalls(), 0);
  assert.deepEqual(valid.initialized, [{ projectId: 'demo-retlex' }]);
  for (const invalid of [{ ...env, NODE_ENV: 'production', FIREBASE_ADMIN_PROJECT_ID: 'retlex-ai' },
    { ...env, FIRESTORE_EMULATOR_HOST: '' }, { ...env, FIREBASE_AUTH_EMULATOR_HOST: 'outside.example:9198' },
    { ...env, FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(account) }]) {
    const h = harness(invalid); assert.throws(h.serverAuth); assert.equal(h.adcCalls(), 0); assert.equal(h.initialized.length, 0);
  }
});

test('browser execution cannot initialize Admin or access credentials', () => {
  const h = harness(production, true); assert.throws(h.serverAuth, /server-only/);
  assert.equal(h.adcCalls(), 0); assert.equal(h.initialized.length, 0);
});
