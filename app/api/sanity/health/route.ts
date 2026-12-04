import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../src/lib/firebaseAdmin';
import { verifySanitySupplierConnection } from '../../../../src/lib/sanityClient';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const connection = await verifySanitySupplierConnection();
  return NextResponse.json(connection, {
    status: connection.status,
    headers: NO_STORE_HEADERS,
  });
}
