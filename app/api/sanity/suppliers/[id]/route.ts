import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../../src/lib/sanityClient';
import {
  parseBoundedJsonBody,
  validateSanityDocumentId,
  validateUpdateSupplierInput,
} from '../../../../../src/lib/supplierValidation';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id: rawId } = await context.params;
  const idValidation = validateSanityDocumentId(rawId);
  if (!idValidation.ok) {
    return NextResponse.json(
      { error: idValidation.error, code: 'INVALID_REQUEST' },
      { status: idValidation.status, headers: NO_STORE_HEADERS }
    );
  }
  const docId = idValidation.data;

  const bodyRes = await parseBoundedJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateUpdateSupplierInput(bodyRes.data);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: 'VALIDATION_ERROR' },
      { status: validated.status, headers: NO_STORE_HEADERS }
    );
  }
  const updates = validated.data;

  const existingRes = await executeSanityGroqQuery<{
    _id: string;
    _rev: string;
    supplierId?: string;
  } | null>(
    `*[_type == "supplier" && _id == $id][0]{ _id, _rev, supplierId }`,
    { id: docId }
  );

  if (!existingRes.ok) {
    return NextResponse.json(
      {
        error: existingRes.error,
        code: existingRes.code,
        statusCode: existingRes.status,
      },
      { status: existingRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const existingDoc = existingRes.result;
  if (!existingDoc?._id) {
    return NextResponse.json(
      { error: 'Supplier record not found.', code: 'NOT_FOUND' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (updates._rev && existingDoc._rev && updates._rev !== existingDoc._rev) {
    return NextResponse.json(
      {
        error:
          'This supplier record was modified concurrently. Please refresh the supplier list and try again.',
        code: 'CONCURRENT_MODIFICATION',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  if (
    updates.supplierId &&
    updates.supplierId.toLowerCase() !== (existingDoc.supplierId || '').trim().toLowerCase()
  ) {
    const duplicateCheck = await executeSanityGroqQuery<{ _id: string } | null>(
      `*[_type == "supplier" && lower(supplierId) == $lowerId && _id != $id][0]{ _id }`,
      { lowerId: updates.supplierId.toLowerCase(), id: docId }
    );

    if (!duplicateCheck.ok) {
      return NextResponse.json(
        {
          error: duplicateCheck.error,
          code: duplicateCheck.code,
          statusCode: duplicateCheck.status,
        },
        { status: duplicateCheck.status, headers: NO_STORE_HEADERS }
      );
    }

    if (duplicateCheck.result?._id) {
      return NextResponse.json(
        {
          error: `Supplier ID "${updates.supplierId}" is already assigned to another supplier.`,
          code: 'DUPLICATE_SUPPLIER_ID',
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
  }

  const setFields: Record<string, unknown> = {};
  const unsetFields: string[] = [];

  if (updates.supplierId !== undefined) setFields.supplierId = updates.supplierId;
  if (updates.companyName !== undefined) setFields.companyName = updates.companyName;
  if (updates.status !== undefined) setFields.status = updates.status;

  const optionalKeys = ['contactPerson', 'phone', 'email', 'address'] as const;
  for (const key of optionalKeys) {
    if (key in updates) {
      const value = updates[key];
      if (value === null) {
        unsetFields.push(key);
      } else if (value !== undefined) {
        setFields[key] = value;
      }
    }
  }

  const patchOp: Record<string, unknown> = {
    id: docId,
  };
  const targetRevision = updates._rev || existingDoc._rev;
  if (targetRevision) {
    patchOp.ifRevisionID = targetRevision;
  }
  if (Object.keys(setFields).length > 0) {
    patchOp.set = setFields;
  }
  if (unsetFields.length > 0) {
    patchOp.unset = unsetFields;
  }

  const mutation = await mutateSanityDocuments([{ patch: patchOp }]);
  if (!mutation.ok) {
    const isConflict = mutation.code === 'SANITY_CONFLICT' || mutation.status === 409;
    return NextResponse.json(
      {
        error: isConflict
          ? 'This supplier record was modified concurrently. Please refresh the supplier list and try again.'
          : mutation.error,
        code: isConflict ? 'CONCURRENT_MODIFICATION' : mutation.code,
        statusCode: isConflict ? 409 : mutation.status,
      },
      { status: isConflict ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Supplier saved successfully.',
      supplier: mutation.document,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
