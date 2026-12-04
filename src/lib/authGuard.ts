import {
  AuthConfigErrorCode,
  getFirebaseAdminAuth,
  inspectAuthConfiguration,
  isAdminEmailMatch,
} from './firebaseAdmin';

export type AdminTokenAuthResult =
  | {
      ok: true;
      uid: string;
      email: string;
      name: string | null;
      picture: string | null;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code:
        | 'MISSING_TOKEN'
        | 'INVALID_ID_TOKEN'
        | 'TOKEN_EXPIRED'
        | 'FORBIDDEN_USER'
        | 'UNVERIFIED_OR_INVALID_PROVIDER'
        | AuthConfigErrorCode;
      error: string;
      missingVars?: string[];
    };

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function requireAdminBearerToken(req: Request): Promise<AdminTokenAuthResult> {
  const config = inspectAuthConfiguration();
  if (!config.ready) {
    return {
      ok: false,
      status: 503,
      code: config.code === 'OK' ? 'CONFIG_MISSING' : config.code,
      error: config.setupMessage || 'Server authentication configuration is incomplete.',
      missingVars: config.missingVars,
    };
  }

  const idToken = extractBearerToken(req);
  if (!idToken) {
    return {
      ok: false,
      status: 401,
      code: 'MISSING_TOKEN',
      error: 'Authentication required. Missing Authorization Bearer token.',
    };
  }

  try {
    const auth = getFirebaseAdminAuth();
    // Starter Tier IAM-free verification: checkRevoked = false
    const decoded = await auth.verifyIdToken(idToken, false);

    const expectedProjectId = config.firebaseProjectId;
    const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (decoded.aud !== expectedProjectId || decoded.iss !== expectedIssuer) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_ID_TOKEN',
        error: 'ID token issuer or audience does not match this Firebase project.',
      };
    }

    if (typeof decoded.exp === 'number' && decoded.exp <= nowSeconds) {
      return {
        ok: false,
        status: 401,
        code: 'TOKEN_EXPIRED',
        error: 'Firebase ID token has expired. Please refresh or sign in again.',
      };
    }

    if (decoded.email_verified !== true || decoded.firebase?.sign_in_provider !== 'google.com') {
      return {
        ok: false,
        status: 403,
        code: 'UNVERIFIED_OR_INVALID_PROVIDER',
        error: 'Access denied: A verified Google account is required.',
      };
    }

    if (!isAdminEmailMatch(decoded.email)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_USER',
        error: 'Access denied: This Google account is not authorized as the pharmacy administrator.',
      };
    }

    return {
      ok: true,
      uid: decoded.uid,
      email: decoded.email || '',
      name: typeof decoded.name === 'string' ? decoded.name : null,
      picture: typeof decoded.picture === 'string' ? decoded.picture : null,
    };
  } catch (err: any) {
    const codeStr = String(err?.code || '');
    if (codeStr === 'auth/id-token-expired') {
      return {
        ok: false,
        status: 401,
        code: 'TOKEN_EXPIRED',
        error: 'Firebase ID token has expired. Refreshing authentication is required.',
      };
    }

    return {
      ok: false,
      status: 401,
      code: 'INVALID_ID_TOKEN',
      error: 'Invalid Firebase ID token. Please sign in again.',
    };
  }
}
