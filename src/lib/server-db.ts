import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function adminApp() {
  if (typeof window !== 'undefined') throw new Error('Admin Firebase is server-only');
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const serviceAccountJson = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON;
  const authEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST;
  if (process.env.NODE_ENV === 'production' && (!projectId || projectId.startsWith('demo-'))) {
    throw new Error('Production requires an explicit real FIREBASE_ADMIN_PROJECT_ID');
  }
  if (authEmulator || firestoreEmulator) {
    if (process.env.NODE_ENV === 'production' || !projectId?.startsWith('demo-') ||
        !authEmulator || !firestoreEmulator ||
        ![authEmulator, firestoreEmulator].every(host => /^127\.0\.0\.1:\d+$/.test(host))) {
      throw new Error('Emulators require a demo project and both loopback endpoints outside production');
    }
    if (serviceAccountJson) throw new Error('Service-account credentials must not be used with emulators');
  }
  const existing = getApps().find(app => app.name === 'retlex-admin');
  if (existing) return existing;
  let credential;
  if (serviceAccountJson) {
    // Accept the complete Google-issued JSON only in the server runtime. Never
    // include parsing errors or credential contents in an error response/log.
    try {
      const account = JSON.parse(serviceAccountJson);
      if (!projectId || account?.type !== 'service_account' || account.project_id !== projectId ||
          typeof account.client_email !== 'string' || !account.client_email.trim() ||
          typeof account.private_key !== 'string' || !account.private_key.trim()) {
        throw new Error('Invalid service account');
      }
      credential = cert({ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key });
    } catch {
      throw new Error('Invalid Firebase Admin service-account configuration; check its format and project');
    }
  } else if (!authEmulator) {
    credential = applicationDefault();
  }
  return initializeApp({
    ...(projectId ? { projectId } : {}),
    ...(credential ? { credential } : {}),
  }, 'retlex-admin');
}
export async function serverDb() { return getFirestore(adminApp()); }
export function serverAuth() { return getAuth(adminApp()); }
