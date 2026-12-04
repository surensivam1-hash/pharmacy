import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../src/lib/sanityClient';
import {
  buildDeterministicSupplierDocId,
  parseBoundedJsonBody,
  validateCreateSupplierInput,
} from '../../../../src/lib/supplierValidation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const groqQuery = `*[_type == "supplier"] | order(companyName asc) {
  _id,
  _rev,
  supplierId,
  companyName,
  contactPerson,
  phone,
  email,
  address,
  status
}`;

  const queryResult = await executeSanityGroqQuery<any[]>(groqQuery);

  if (!queryResult.ok) {
    return NextResponse.json(
      {
        error: queryResult.error,
        code: queryResult.code,
        statusCode: queryResult.status,
      },
      { status: queryResult.status, headers: NO_STORE_HEADERS }
    );
  }

  const supplierResult = Array.isArray(queryResult.result) ? queryResult.result : [];
  return NextResponse.json(supplierResult, { headers: NO_STORE_HEADERS });
}

export async function POST(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const writeConfig = inspectSanityWriteConfiguration();
  if (!writeConfig.ready) {
    return NextResponse.json(
      {
        error: writeConfig.error,
        code: writeConfig.code,
        statusCode: 503,
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const bodyRes = await parseBoundedJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateCreateSupplierInput(bodyRes.data);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: 'VALIDATION_ERROR' },
      { status: validated.status, headers: NO_STORE_HEADERS }
    );
  }

  const input = validated.data;

  // Check existing documents (including legacy UUID-keyed records like SUP001 / SUP002)
  const existingCheck = await executeSanityGroqQuery<{ _id: string; supplierId?: string } | null>(
    `*[_type == "supplier" && lower(supplierId) == $lowerId][0]{ _id, supplierId }`,
    { lowerId: input.supplierId.toLowerCase() }
  );

  if (!existingCheck.ok) {
    return NextResponse.json(
      {
        error: existingCheck.error,
        code: existingCheck.code,
        statusCode: existingCheck.status,
      },
      { status: existingCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  if (existingCheck.result?._id) {
    return NextResponse.json(
      {
        error: `Supplier ID "${input.supplierId}" already exists. Supplier ID must be unique.`,
        code: 'DUPLICATE_SUPPLIER_ID',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  // Deterministic document ID + Sanity `create` mutation enforces atomic uniqueness
  // even under concurrent POST requests with the same Supplier ID.
  const deterministicId = buildDeterministicSupplierDocId(input.supplierId);
  const newDocument: Record<string, unknown> = {
    _id: deterministicId,
    _type: 'supplier',
    supplierId: input.supplierId,
    companyName: input.companyName,
    status: input.status,
  };

  if (input.contactPerson !== undefined) newDocument.contactPerson = input.contactPerson;
  if (input.phone !== undefined) newDocument.phone = input.phone;
  if (input.email !== undefined) newDocument.email = input.email;
  if (input.address !== undefined) newDocument.address = input.address;

  const mutation = await mutateSanityDocuments([{ create: newDocument }]);
  if (!mutation.ok) {
    const isDuplicate = mutation.code === 'SANITY_CONFLICT' || mutation.status === 409;
    return NextResponse.json(
      {
        error: isDuplicate
          ? `Supplier ID "${input.supplierId}" already exists. Supplier ID must be unique.`
          : mutation.error,
        code: isDuplicate ? 'DUPLICATE_SUPPLIER_ID' : mutation.code,
        statusCode: isDuplicate ? 409 : mutation.status,
      },
      { status: isDuplicate ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Supplier saved successfully.',
      supplier: mutation.document,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
