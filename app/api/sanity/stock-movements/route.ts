import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../src/lib/sanityClient';
import {
  computeSanityMedicineStatus,
  detectMedicineStatusConventions,
} from '../../../../src/lib/medicineValidation';
import {
  buildDeterministicMovementDocId,
  detectStockMovementAdminField,
  evaluateStockMovementTransition,
  ExistingMedicineForMovement,
  formatMovementNotesWithAdmin,
  parseBoundedMovementJsonBody,
  validateCreateStockMovementInput,
} from '../../../../src/lib/stockMovementValidation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const groqQuery = `*[_type == "stockMovement"]
  | order(movementDate desc, _id asc) {
    _id,
    medicine,
    "medicineDetails": medicine->{
      _id,
      medicineId,
      medicineName,
      batchNumber,
      unit
    },
    movementType,
    quantity,
    movementDate,
    supplier,
    "supplierDetails": supplier->{
      _id,
      supplierId,
      companyName
    },
    referenceNumber,
    notes,
    performedBy,
    recordedBy,
    createdBy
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

  const movementResult = Array.isArray(queryResult.result) ? queryResult.result : [];
  return NextResponse.json(movementResult, { headers: NO_STORE_HEADERS });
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

  const bodyRes = await parseBoundedMovementJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: bodyRes.code },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateCreateStockMovementInput(bodyRes.data);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: validated.code },
      { status: validated.status, headers: NO_STORE_HEADERS }
    );
  }
  const input = validated.data;

  const movementDocId = buildDeterministicMovementDocId(input.requestId);

  // Reject repeated/replayed submission IDs before mutating stock
  const duplicateRequestCheck = await executeSanityGroqQuery<{ _id: string } | null>(
    `*[_type == "stockMovement" && _id == $movId][0]{ _id }`,
    { movId: movementDocId }
  );

  if (!duplicateRequestCheck.ok) {
    return NextResponse.json(
      {
        error: duplicateRequestCheck.error,
        code: duplicateRequestCheck.code,
        statusCode: duplicateRequestCheck.status,
      },
      { status: duplicateRequestCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  if (duplicateRequestCheck.result?._id) {
    return NextResponse.json(
      {
        error:
          'Duplicate submission rejected: this stock movement request has already been recorded.',
        code: 'DUPLICATE_SUBMISSION',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  // Load current medicine batch document with _rev for optimistic concurrency
  const medRes = await executeSanityGroqQuery<ExistingMedicineForMovement | null>(
    `*[_type == "medicine" && _id == $medId][0]{
      _id,
      _rev,
      medicineId,
      medicineName,
      batchNumber,
      unit,
      currentQuantity,
      minimumStockThreshold,
      expiryDate,
      status
    }`,
    { medId: input.medicineDocId }
  );

  if (!medRes.ok) {
    return NextResponse.json(
      {
        error: medRes.error,
        code: medRes.code,
        statusCode: medRes.status,
      },
      { status: medRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const existingMed = medRes.result;
  if (!existingMed?._id) {
    return NextResponse.json(
      {
        error: 'Selected medicine batch record was not found in Sanity CMS.',
        code: 'MEDICINE_NOT_FOUND',
      },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const transition = evaluateStockMovementTransition({
    medicine: existingMed,
    movementType: input.movementType,
    quantity: input.quantity,
    expectedRev: input.expectedRev,
  });

  if (!transition.ok) {
    return NextResponse.json(
      { error: transition.error, code: transition.code },
      { status: transition.status, headers: NO_STORE_HEADERS }
    );
  }

  // Verify optional supplier reference exists in Sanity CMS
  if (input.supplierRefId) {
    const supplierCheck = await executeSanityGroqQuery<{ _id: string } | null>(
      `*[_type == "supplier" && _id == $supplierId][0]{ _id }`,
      { supplierId: input.supplierRefId }
    );

    if (!supplierCheck.ok) {
      return NextResponse.json(
        {
          error: supplierCheck.error,
          code: supplierCheck.code,
          statusCode: supplierCheck.status,
        },
        { status: supplierCheck.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!supplierCheck.result?._id) {
      return NextResponse.json(
        {
          error: 'The selected Supplier does not exist in Sanity CMS.',
          code: 'INVALID_SUPPLIER_REFERENCE',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  // Match existing medicine status convention without altering unit, price, or expiryDate
  const medSamplesRes = await executeSanityGroqQuery<Array<{ status?: unknown }>>(
    `*[_type == "medicine"][0..9]{ status }`
  );
  const medSamples = [
    existingMed,
    ...(medSamplesRes.ok && Array.isArray(medSamplesRes.result)
      ? medSamplesRes.result
      : []),
  ];
  const medConventions = detectMedicineStatusConventions(medSamples);

  const medicinePatchSet: Record<string, unknown> = {
    currentQuantity: transition.data.newQuantity,
  };
  if (medConventions.mode === 'stock-labels') {
    medicinePatchSet.status = computeSanityMedicineStatus({
      conventions: medConventions,
      currentQuantity: transition.data.newQuantity,
      minimumStockThreshold: transition.data.minimumStockThreshold,
      expiryDate: transition.data.expiryDate,
    });
  }

  // Record authenticated administrator identity according to the existing stockMovement schema
  const movementSamplesRes = await executeSanityGroqQuery<
    Array<Record<string, unknown>>
  >(`*[_type == "stockMovement"][0..9]{ performedBy, recordedBy, createdBy }`);
  const existingAdminField = detectStockMovementAdminField(
    movementSamplesRes.ok && Array.isArray(movementSamplesRes.result)
      ? movementSamplesRes.result
      : []
  );

  const formattedNotes = formatMovementNotesWithAdmin({
    userNotes: input.notes,
    adminEmail: authCheck.email,
    includeAdminInNotes: !existingAdminField,
  });

  const movementDoc: Record<string, unknown> = {
    _id: movementDocId,
    _type: 'stockMovement',
    medicine: {
      _type: 'reference',
      _ref: existingMed._id,
    },
    movementType: input.movementType,
    quantity: input.quantity,
    movementDate: new Date().toISOString(),
  };

  if (input.supplierRefId) {
    movementDoc.supplier = {
      _type: 'reference',
      _ref: input.supplierRefId,
    };
  }
  if (input.referenceNumber) {
    movementDoc.referenceNumber = input.referenceNumber;
  }
  if (formattedNotes) {
    movementDoc.notes = formattedNotes;
  }
  if (existingAdminField) {
    movementDoc[existingAdminField] = authCheck.email;
  }

  const patchOp: Record<string, unknown> = {
    id: existingMed._id,
    set: medicinePatchSet,
  };
  if (existingMed._rev) {
    patchOp.ifRevisionID = existingMed._rev;
  }

  // Single atomic Sanity transaction: patch medicine stock + create stockMovement audit record
  const mutation = await mutateSanityDocuments([
    { patch: patchOp },
    { create: movementDoc },
  ]);

  if (!mutation.ok) {
    if (mutation.code === 'SANITY_CONFLICT' || mutation.status === 409) {
      const recheckDup = await executeSanityGroqQuery<{ _id: string } | null>(
        `*[_type == "stockMovement" && _id == $movId][0]{ _id }`,
        { movId: movementDocId }
      );
      if (recheckDup.ok && recheckDup.result?._id) {
        return NextResponse.json(
          {
            error:
              'Duplicate submission rejected: this stock movement request has already been recorded.',
            code: 'DUPLICATE_SUBMISSION',
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          error:
            'Stock quantity changed concurrently before your transaction completed. Inventory has been refreshed—please verify current stock and try again.',
          code: 'CONCURRENT_MODIFICATION',
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        error: mutation.error,
        code: mutation.code,
        statusCode: mutation.status,
      },
      { status: mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  const updatedBatchDoc = mutation.documents?.[0] ?? mutation.document ?? null;
  const createdMovementDoc = mutation.documents?.[1] ?? null;

  return NextResponse.json(
    {
      message: 'Stock movement recorded atomically in Sanity CMS.',
      transactionId: mutation.transactionId,
      previousQuantity: transition.data.previousQuantity,
      newQuantity: transition.data.newQuantity,
      medicineBatch: updatedBatchDoc,
      movement: createdMovementDoc,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
