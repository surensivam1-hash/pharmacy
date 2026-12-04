import { NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  inspectAuthConfiguration,
} from '../../../../src/lib/firebaseAdmin';
import {
  extractBearerToken,
  requireAdminBearerToken,
} from '../../../../src/lib/authGuard';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const config = inspectAuthConfiguration();

    if (!config.ready) {
      return NextResponse.json(
        {
          authenticated: false,
          configured: false,
          setupRequired: true,
          setupMessage: config.setupMessage,
          missingVars: config.missingVars,
          firebaseProjectId: config.firebaseProjectId,
          code: config.code,
          error: config.setupMessage || 'Server authentication setup is incomplete.',
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const token = extractBearerToken(req);
    if (!token) {
      return NextResponse.json(
        {
          authenticated: false,
          configured: true,
          setupRequired: false,
          missingVars: [],
          firebaseProjectId: config.firebaseProjectId,
          code: 'MISSING_TOKEN',
          error: 'Authentication required. Please sign in with Google.',
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const authResult = await requireAdminBearerToken(req);
    if (!authResult.ok) {
      const isSetupIssue = authResult.status === 503;
      return NextResponse.json(
        {
          authenticated: false,
          configured: !isSetupIssue,
          setupRequired: isSetupIssue,
          setupMessage: isSetupIssue ? authResult.error : undefined,
          missingVars: authResult.missingVars || [],
          firebaseProjectId: config.firebaseProjectId,
          code: authResult.code,
          error: authResult.error,
        },
        { status: authResult.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        authenticated: true,
        configured: true,
        setupRequired: false,
        missingVars: [],
        firebaseProjectId: config.firebaseProjectId,
        user: {
          uid: authResult.uid,
          email: authResult.email,
          name: authResult.name,
          picture: authResult.picture,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        authenticated: false,
        configured: false,
        setupRequired: true,
        code: 'INTERNAL_CONFIG_ERROR',
        error: 'Unable to verify server authentication configuration.',
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
