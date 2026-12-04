import { createClient, SanityClient } from '@sanity/client';

const DEFAULT_SANITY_PROJECT_ID = 'nju72ut0';
const DEFAULT_SANITY_DATASET = 'production';
const DEFAULT_SANITY_API_VERSION = '2026-11-30';
const SANITY_PERSPECTIVE = 'published' as const;

export type SanityErrorCode =
  | 'SANITY_CONFIG_MISSING'
  | 'SANITY_WRITE_CONFIG_MISSING'
  | 'SANITY_UPSTREAM_ERROR';

export interface SanityServerConfiguration {
  ready: boolean;
  projectId: string;
  dataset: string;
  apiVersion: string;
  perspective: typeof SANITY_PERSPECTIVE;
  token?: string;
  code?: 'SANITY_CONFIG_MISSING' | 'SANITY_WRITE_CONFIG_MISSING';
  error?: string;
}

export type SanityQueryResult<T> =
  | {
      ok: true;
      result: T;
      projectId: string;
      dataset: string;
      apiVersion: string;
      perspective: typeof SANITY_PERSPECTIVE;
    }
  | {
      ok: false;
      status: number;
      code: SanityErrorCode;
      error: string;
    };

export function inspectSanityConfiguration(): SanityServerConfiguration {
  const projectId = process.env.SANITY_PROJECT_ID?.trim() || DEFAULT_SANITY_PROJECT_ID;
  const dataset = process.env.SANITY_DATASET?.trim() || DEFAULT_SANITY_DATASET;
  const apiVersion = process.env.SANITY_API_VERSION?.trim() || DEFAULT_SANITY_API_VERSION;
  const token = process.env.SANITY_API_READ_TOKEN?.trim();

  if (!token) {
    return {
      ready: false,
      projectId,
      dataset,
      apiVersion,
      perspective: SANITY_PERSPECTIVE,
      code: 'SANITY_CONFIG_MISSING',
      error:
        'Server configuration error: SANITY_API_READ_TOKEN is missing. Authenticated Sanity Content Lake reads require a server-only read token.',
    };
  }

  return {
    ready: true,
    projectId,
    dataset,
    apiVersion,
    perspective: SANITY_PERSPECTIVE,
    token,
  };
}

export function inspectSanityWriteConfiguration(): SanityServerConfiguration {
  const projectId = process.env.SANITY_PROJECT_ID?.trim() || DEFAULT_SANITY_PROJECT_ID;
  const dataset = process.env.SANITY_DATASET?.trim() || DEFAULT_SANITY_DATASET;
  const apiVersion = process.env.SANITY_API_VERSION?.trim() || DEFAULT_SANITY_API_VERSION;
  const token = process.env.SANITY_API_WRITE_TOKEN?.trim();

  if (!token) {
    return {
      ready: false,
      projectId,
      dataset,
      apiVersion,
      perspective: SANITY_PERSPECTIVE,
      code: 'SANITY_WRITE_CONFIG_MISSING',
      error:
        'Server configuration error: SANITY_API_WRITE_TOKEN is not configured. Persistent supplier updates require a server-only Sanity write token.',
    };
  }

  return {
    ready: true,
    projectId,
    dataset,
    apiVersion,
    perspective: SANITY_PERSPECTIVE,
    token,
  };
}

/**
 * Server-only Sanity client configured with SANITY_API_READ_TOKEN (Authorization: Bearer <token>).
 * Throws if SANITY_API_READ_TOKEN is not configured rather than falling back to public access.
 */
export function getSanityServerClient(): SanityClient {
  const config = inspectSanityConfiguration();
  if (!config.ready || !config.token) {
    throw new Error(config.error || 'SANITY_API_READ_TOKEN is not configured.');
  }

  return createClient({
    projectId: config.projectId,
    dataset: config.dataset,
    apiVersion: config.apiVersion,
    useCdn: false,
    perspective: config.perspective,
    token: config.token,
  });
}

function sanitizeUpstreamError(rawText: string, token: string): string {
  let message = rawText;
  try {
    const parsed = JSON.parse(rawText);
    message = parsed?.error?.description || parsed?.message || parsed?.error || rawText;
  } catch {
    // keep rawText
  }

  if (typeof message !== 'string') {
    message = String(message ?? 'Sanity upstream request failed');
  }

  // Defensive redaction so credentials can never leak via error messages
  if (token && message.includes(token)) {
    message = message.split(token).join('[REDACTED]');
  }
  message = message.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');

  return message.trim() || 'Sanity upstream request failed';
}

function buildSanityAuthHeaders(token: string): {
  headers: Headers;
  authorizationHeaderIncluded: boolean;
} {
  const headers = new Headers({
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  });
  const authValue = headers.get('authorization') || '';
  const authorizationHeaderIncluded =
    /^Bearer\s+\S+/.test(authValue) && authValue === `Bearer ${token}`;
  return { headers, authorizationHeaderIncluded };
}

export type SanityMutationResult<T = Record<string, unknown>> =
  | {
      ok: true;
      document: T | null;
      documents?: Array<T | null>;
      transactionId?: string;
    }
  | {
      ok: false;
      status: number;
      code: SanityErrorCode | 'SANITY_CONFLICT';
      error: string;
    };

/**
 * Executes authenticated mutations against Sanity Content Lake using server-only
 * SANITY_API_WRITE_TOKEN. Uses visibility=sync and returnDocuments=true so
 * subsequent published reads reflect committed writes immediately.
 */
export async function mutateSanityDocuments<T = Record<string, unknown>>(
  mutations: Record<string, unknown>[]
): Promise<SanityMutationResult<T>> {
  const config = inspectSanityWriteConfiguration();
  if (!config.ready || !config.token) {
    return {
      ok: false,
      status: 503,
      code: 'SANITY_WRITE_CONFIG_MISSING',
      error:
        config.error ||
        'Server configuration error: SANITY_API_WRITE_TOKEN is not configured.',
    };
  }

  const endpoint = `https://${config.projectId}.api.sanity.io/v${config.apiVersion}/data/mutate/${config.dataset}?returnDocuments=true&visibility=sync`;
  const { headers } = buildSanityAuthHeaders(config.token);
  headers.set('Content-Type', 'application/json');

  try {
    const upstreamResponse = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mutations }),
      cache: 'no-store',
    });

    const httpStatus = upstreamResponse.status;
    const responseText = await upstreamResponse.text();

    if (!upstreamResponse.ok) {
      const sanitizedError = sanitizeUpstreamError(responseText, config.token);
      console.warn('[Sanity Write Client] Upstream error:', { httpStatus });

      const isConflict =
        httpStatus === 409 ||
        /already exists|revision/i.test(sanitizedError);

      return {
        ok: false,
        status: isConflict ? 409 : httpStatus,
        code: isConflict ? 'SANITY_CONFLICT' : 'SANITY_UPSTREAM_ERROR',
        error: isConflict
          ? sanitizedError
          : sanitizedError || 'Sanity mutation failed.',
      };
    }

    const parsed = JSON.parse(responseText);
    const resultsArray = Array.isArray(parsed?.results) ? parsed.results : [];
    const firstResult = resultsArray[0] ?? null;
    const document = (firstResult?.document ?? null) as T | null;
    const documents = resultsArray.map((r: any) => (r?.document ?? null) as T | null);

    return {
      ok: true,
      document,
      documents,
      transactionId: typeof parsed?.transactionId === 'string' ? parsed.transactionId : undefined,
    };
  } catch (error: any) {
    const safeMsg = sanitizeUpstreamError(
      error?.message || 'Failed to execute Sanity mutation',
      config.token
    );
    console.warn('[Sanity Write Client] Fetch exception:', safeMsg);
    return {
      ok: false,
      status: 502,
      code: 'SANITY_UPSTREAM_ERROR',
      error: safeMsg,
    };
  }
}

/**
 * Executes a published-perspective GROQ query against Sanity Content Lake
 * using server-only SANITY_API_READ_TOKEN in the Authorization: Bearer header.
 * Never falls back to unauthenticated public reads when SANITY_API_READ_TOKEN is absent.
 */
export async function executeSanityGroqQuery<T>(
  groqQuery: string,
  params?: Record<string, string | number | boolean>
): Promise<SanityQueryResult<T> & { authorizationHeaderIncluded?: boolean }> {
  const config = inspectSanityConfiguration();
  if (!config.ready || !config.token) {
    return {
      ok: false,
      status: 503,
      code: 'SANITY_CONFIG_MISSING',
      authorizationHeaderIncluded: false,
      error:
        config.error ||
        'Server configuration error: SANITY_API_READ_TOKEN is missing.',
    };
  }

  const endpoint = `https://${config.projectId}.api.sanity.io/v${config.apiVersion}/data/query/${config.dataset}`;
  const searchParams = new URLSearchParams({
    query: groqQuery,
    perspective: config.perspective,
  });
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      searchParams.set(`$${key}`, JSON.stringify(value));
    }
  }
  const targetUrl = `${endpoint}?${searchParams.toString()}`;
  const { headers, authorizationHeaderIncluded } = buildSanityAuthHeaders(config.token);

  try {
    const upstreamResponse = await fetch(targetUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    const httpStatus = upstreamResponse.status;
    const responseText = await upstreamResponse.text();

    if (!upstreamResponse.ok) {
      const sanitizedError = sanitizeUpstreamError(responseText, config.token);
      console.warn('[Sanity Server Client] Upstream error:', { httpStatus });

      return {
        ok: false,
        status: httpStatus,
        code: 'SANITY_UPSTREAM_ERROR',
        authorizationHeaderIncluded,
        error: sanitizedError,
      };
    }

    const data = JSON.parse(responseText);
    return {
      ok: true,
      result: (data?.result ?? []) as T,
      projectId: config.projectId,
      dataset: config.dataset,
      apiVersion: config.apiVersion,
      perspective: config.perspective,
      authorizationHeaderIncluded,
    };
  } catch (error: any) {
    const safeMsg = sanitizeUpstreamError(
      error?.message || 'Failed to connect to Sanity upstream',
      config.token
    );
    console.warn('[Sanity Server Client] Fetch exception:', safeMsg);
    return {
      ok: false,
      status: 502,
      code: 'SANITY_UPSTREAM_ERROR',
      authorizationHeaderIncluded,
      error: safeMsg,
    };
  }
}

export interface SanitySupplierConnectionResult {
  connected: boolean;
  authenticatedRead: boolean;
  authorizationHeaderIncluded: boolean;
  tokenAcceptedBySanity: boolean;
  projectAuthCheckStatus?: number;
  publishedQueryStatus?: number;
  status: number;
  projectId: string;
  dataset: string;
  apiVersion: string;
  perspective: typeof SANITY_PERSPECTIVE;
  supplierCount?: number;
  code?: SanityErrorCode;
  error?: string;
  checkedAt: string;
}

/**
 * Safe server-side connection check that verifies:
 * 1) SANITY_API_READ_TOKEN is present and attached as Authorization: Bearer <token>
 * 2) Sanity's auth-required project endpoint (/projects/<id>) accepts the token
 *    (unlike public published dataset queries, /projects/<id> returns 401 when unauthenticated)
 * 3) A published-perspective supplier GROQ query succeeds with that token
 * Never logs or returns the token or sensitive record data.
 */
export async function verifySanitySupplierConnection(): Promise<SanitySupplierConnectionResult> {
  const config = inspectSanityConfiguration();
  const checkedAt = new Date().toISOString();

  if (!config.ready || !config.token) {
    return {
      connected: false,
      authenticatedRead: false,
      authorizationHeaderIncluded: false,
      tokenAcceptedBySanity: false,
      status: 503,
      projectId: config.projectId,
      dataset: config.dataset,
      apiVersion: config.apiVersion,
      perspective: config.perspective,
      code: 'SANITY_CONFIG_MISSING',
      error:
        config.error ||
        'Server configuration error: SANITY_API_READ_TOKEN is missing.',
      checkedAt,
    };
  }

  const { headers, authorizationHeaderIncluded } = buildSanityAuthHeaders(config.token);

  // Check 1: Auth-required Sanity endpoint (rejects unauthenticated requests with HTTP 401 even when dataset is public)
  let projectAuthCheckStatus: number;
  try {
    const projectRes = await fetch(
      `https://${config.projectId}.api.sanity.io/v${config.apiVersion}/projects/${config.projectId}`,
      {
        method: 'GET',
        headers,
        cache: 'no-store',
      }
    );
    projectAuthCheckStatus = projectRes.status;
    const projectBody = await projectRes.text();

    if (projectAuthCheckStatus === 401) {
      const sanitizedError = sanitizeUpstreamError(projectBody, config.token);
      return {
        connected: false,
        authenticatedRead: false,
        authorizationHeaderIncluded,
        tokenAcceptedBySanity: false,
        projectAuthCheckStatus,
        status: 401,
        projectId: config.projectId,
        dataset: config.dataset,
        apiVersion: config.apiVersion,
        perspective: config.perspective,
        code: 'SANITY_UPSTREAM_ERROR',
        error: sanitizedError,
        checkedAt,
      };
    }

    if (!projectRes.ok && projectAuthCheckStatus !== 403) {
      const sanitizedError = sanitizeUpstreamError(projectBody, config.token);
      return {
        connected: false,
        authenticatedRead: false,
        authorizationHeaderIncluded,
        tokenAcceptedBySanity: false,
        projectAuthCheckStatus,
        status: projectAuthCheckStatus,
        projectId: config.projectId,
        dataset: config.dataset,
        apiVersion: config.apiVersion,
        perspective: config.perspective,
        code: 'SANITY_UPSTREAM_ERROR',
        error: sanitizedError,
        checkedAt,
      };
    }
  } catch (error: any) {
    const safeMsg = sanitizeUpstreamError(
      error?.message || 'Failed to verify Sanity token with project endpoint',
      config.token
    );
    return {
      connected: false,
      authenticatedRead: false,
      authorizationHeaderIncluded,
      tokenAcceptedBySanity: false,
      status: 502,
      projectId: config.projectId,
      dataset: config.dataset,
      apiVersion: config.apiVersion,
      perspective: config.perspective,
      code: 'SANITY_UPSTREAM_ERROR',
      error: safeMsg,
      checkedAt,
    };
  }

  // Check 2: Published supplier GROQ query using the same Bearer token
  const probe = await executeSanityGroqQuery<{ supplierCount?: number }>(
    `{ "supplierCount": count(*[_type == "supplier"]) }`
  );

  if (!probe.ok) {
    return {
      connected: false,
      authenticatedRead: false,
      authorizationHeaderIncluded: Boolean(probe.authorizationHeaderIncluded),
      tokenAcceptedBySanity: false,
      projectAuthCheckStatus,
      publishedQueryStatus: probe.status,
      status: probe.status,
      projectId: config.projectId,
      dataset: config.dataset,
      apiVersion: config.apiVersion,
      perspective: config.perspective,
      code: probe.code,
      error: probe.error,
      checkedAt,
    };
  }

  const count =
    typeof probe.result?.supplierCount === 'number' ? probe.result.supplierCount : 0;

  return {
    connected: true,
    authenticatedRead: true,
    authorizationHeaderIncluded:
      authorizationHeaderIncluded && Boolean(probe.authorizationHeaderIncluded),
    tokenAcceptedBySanity: projectAuthCheckStatus === 200 || projectAuthCheckStatus === 403,
    projectAuthCheckStatus,
    publishedQueryStatus: 200,
    status: 200,
    projectId: probe.projectId,
    dataset: probe.dataset,
    apiVersion: probe.apiVersion,
    perspective: probe.perspective,
    supplierCount: count,
    checkedAt,
  };
}

export interface SanitySupplierResult {
  _id: string;
  supplierId?: string;
  companyName?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  status?: 'active' | 'inactive';
}
