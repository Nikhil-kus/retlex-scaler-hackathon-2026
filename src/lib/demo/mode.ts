type RuntimeConfig = {
  RETLEX_MODE?: string;
  FIREBASE_ADMIN_PROJECT_ID?: string;
  VERCEL_ENV?: string;
};

export function isDemoMode(config: RuntimeConfig = {
  RETLEX_MODE: process.env.RETLEX_MODE,
  FIREBASE_ADMIN_PROJECT_ID: process.env.FIREBASE_ADMIN_PROJECT_ID,
  VERCEL_ENV: process.env.VERCEL_ENV,
}) {
  if (config.RETLEX_MODE === 'production') return false;
  if (config.RETLEX_MODE === 'demo') return true;
  if (config.VERCEL_ENV === 'production') return false;
  const project = config.FIREBASE_ADMIN_PROJECT_ID?.trim();
  return !project || project.startsWith('demo-');
}
