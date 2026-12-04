import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../../../src/lib/sanityClient';
import {
  MAX_MEDICINE_BODY_BYTES,
  detectMedicineStatusConventions,
  validateMedicineDeactivateInput,
  validateMedicineDocId,
} from '../../../../../../src/lib/medicineValidation';

export const dynamic = 'force-dynamic';

export async function POST(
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
  const idValidation = validateMedicineDocId(rawId);
  if (!idValidation.ok) {
    return NextResponse.json(
      { error: idValidation.error, code: 'INVALID_REQUEST' },
      { status: idValidation.status, headers: NO_STORE_HEADERS }
    );
  }
  const docId = idValidation.data;

  let clientRev: string | undefined;
  let rawText = '';
  try {
    rawText = await req.text();
  } catch {
    return NextResponse.json(
      { error: 'Unable to read request body.', code: 'INVALID_REQUEST' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_MEDICINE_BODY_BYTES) {
    return NextResponse.json(
      { error: 'Request body exceeds maximum allowed size.', code: 'INVALID_REQUEST' },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  if (rawText.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: 'Malformed JSON request body.', code: 'INVALID_REQUEST' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'Request body must be a JSON object.', code: 'INVALID_REQUEST' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const validated = validateMedicineDeactivateInput(parsed as Record<string, unknown>);
    if (!validated.ok) {
      return NextResponse.json(
        { error: validated.error, code: 'VALIDATION_ERROR' },
        { status: validated.status, headers: NO_STORE_HEADERS }
      );
    }
    clientRev = validated.data._rev;
  }

  const existingRes = await executeSanityGroqQuery<{
    _id: string;
    _rev: string;
    medicineId?: string;
    batchNumber?: string;
    status?: string;
  } | null>(
    `*[_type == "medicine" && _id == $id][0]{ _id, _rev, medicineId, batchNumber, status }`,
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
      { error: 'Medicine batch record not found.', code: 'NOT_FOUND' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (clientRev && existingDoc._rev && clientRev !== existingDoc._rev) {
    return NextResponse.json(
      {
        error:
          'This medicine batch record was modified concurrently. Please refresh inventory and try again.',
        code: 'CONCURRENT_MODIFICATION',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const sampleRes = await executeSanityGroqQuery<Array<{ status?: unknown }>>(
    `*[_type == "medicine"][0..9]{ status }`
  );
  const samples = [
    existingDoc,
    ...(sampleRes.ok && Array.isArray(sampleRes.result) ? sampleRes.result : []),
  ];
  const conventions = detectMedicineStatusConventions(samples);

  const patchOp: Record<string, unknown> = {
    id: docId,
    set: { status: conventions.inactiveLiteral },
  };
  const targetRevision = clientRev || existingDoc._rev;
  if (targetRevision) {
    patchOp.ifRevisionID = targetRevision;
  }

  const mutation = await mutateSanityDocuments([{ patch: patchOp }]);
  if (!mutation.ok) {
    const isConflict = mutation.code === 'SANITY_CONFLICT' || mutation.status === 409;
    return NextResponse.json(
      {
        error: isConflict
          ? 'This medicine batch record was modified concurrently. Please refresh inventory and try again.'
          : mutation.error,
        code: isConflict ? 'CONCURRENT_MODIFICATION' : mutation.code,
        statusCode: isConflict ? 409 : mutation.status,
      },
      { status: isConflict ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Medicine batch deactivated successfully.',
      batch: mutation.document,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
