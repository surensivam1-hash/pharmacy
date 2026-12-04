import { initializeApp, getApps, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const SANITY_PROJECT_ID_GUARD = 'nju72ut0';

export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'Pragma': 'no-cache',
};

export type AuthConfigErrorCode =
  | 'CONFIG_MISSING'
  | 'INVALID_CONFIG'
  | 'FIREBASE_PROJECT_MISMATCH';

export function getClientFirebaseProjectId(): string {
  return (firebaseConfig.projectId || '').trim();
}

export function getFirebaseProjectId(): string {
  return getClientFirebaseProjectId();
}

export function validateAdminEmailConfig():
  | { ok: true; email: string }
  | { ok: false; code: 'CONFIG_MISSING' | 'INVALID_CONFIG'; missingVar?: 'ADMIN_EMAIL'; error: string } {
  const raw = process.env.ADMIN_EMAIL;
  if (!raw || !raw.trim()) {
    return {
      ok: false,
      code: 'CONFIG_MISSING',
      missingVar: 'ADMIN_EMAIL',
      error: 'ADMIN_EMAIL is not configured.',
    };
  }
  const normalized = raw.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalized)) {
    return {
      ok: false,
      code: 'INVALID_CONFIG',
      error: 'ADMIN_EMAIL must be a valid Google account email address.',
    };
  }
  return { ok: true, email: normalized };
}

export function getConfiguredAdminEmail(): string | null {
  const check = validateAdminEmailConfig();
  return check.ok ? check.email : null;
}

export function isAdminEmailMatch(email?: string | null): boolean {
  const configured = getConfiguredAdminEmail();
  if (!configured || !email) return false;
  return email.trim().toLowerCase() === configured;
}

export interface AuthConfigurationStatus {
  ready: boolean;
  code: AuthConfigErrorCode | 'OK';
  missingVars: string[];
  firebaseProjectId: string;
  setupMessage?: string;
}

export function inspectAuthConfiguration(): AuthConfigurationStatus {
  const clientProjectId = getClientFirebaseProjectId();
  if (!clientProjectId || clientProjectId === 'remixed-project-id') {
    return {
      ready: false,
      code: 'CONFIG_MISSING',
      missingVars: ['firebase-applet-config.json'],
      firebaseProjectId: '',
      setupMessage: 'Firebase client configuration is missing or not provisioned.',
    };
  }

  if (clientProjectId === SANITY_PROJECT_ID_GUARD) {
    return {
      ready: false,
      code: 'FIREBASE_PROJECT_MISMATCH',
      missingVars: [],
      firebaseProjectId: clientProjectId,
      setupMessage: 'Firebase project configuration must remain separate from Sanity project ID.',
    };
  }

  const emailCheck = validateAdminEmailConfig();
  if (!emailCheck.ok) {
    return {
      ready: false,
      code: emailCheck.code,
      missingVars: emailCheck.missingVar ? [emailCheck.missingVar] : [],
      firebaseProjectId: clientProjectId,
      setupMessage: emailCheck.error,
    };
  }

  return {
    ready: true,
    code: 'OK',
    missingVars: [],
    firebaseProjectId: clientProjectId,
  };
}

let cachedAdminApp: App | null = null;

/**
 * Initializes Firebase Admin SDK with projectId only for IAM-free ID token verification
 * (verifyIdToken(idToken, false)). Never calls createSessionCookie, verifySessionCookie,
 * or revokeRefreshTokens, and never requires service account private keys.
 */
export function getFirebaseAdminAuth(): Auth {
  const projectId = getClientFirebaseProjectId();
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }

  if (cachedAdminApp) {
    return getAuth(cachedAdminApp);
  }

  const appName = `__rx_idtoken_admin_${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  cachedAdminApp = existing || initializeApp({ projectId }, appName);
  return getAuth(cachedAdminApp);
}
