import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../src/lib/sanityClient';
import {
  buildDeterministicMedicineDocId,
  computeSanityMedicineStatus,
  detectMedicineStatusConventions,
  parseBoundedMedicineJsonBody,
  validateCreateMedicineInput,
} from '../../../../src/lib/medicineValidation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const groqQuery = `*[_type == "medicine"] | order(medicineName asc, batchNumber asc) {
  _id,
  _rev,
  medicineId,
  medicineName,
  category,
  batchNumber,
  supplier,
  "supplierDetails": supplier->{
    _id,
    supplierId,
    companyName,
    status
  },
  unit,
  unitPrice,
  currentQuantity,
  minimumStockThreshold,
  expiryDate,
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

  const medicineResult = Array.isArray(queryResult.result) ? queryResult.result : [];
  return NextResponse.json(medicineResult, { headers: NO_STORE_HEADERS });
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

  const bodyRes = await parseBoundedMedicineJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateCreateMedicineInput(bodyRes.data);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: 'VALIDATION_ERROR' },
      { status: validated.status, headers: NO_STORE_HEADERS }
    );
  }

  const input = validated.data;

  // Prevent duplicate (medicineId, batchNumber) combinations across all records (including legacy UUID & inactive docs)
  const existingBatchCheck = await executeSanityGroqQuery<{
    _id: string;
    medicineId?: string;
    batchNumber?: string;
    status?: string;
  } | null>(
    `*[_type == "medicine" && lower(medicineId) == $lowerMedId && lower(batchNumber) == $lowerBatchNo][0]{ _id, medicineId, batchNumber, status }`,
    {
      lowerMedId: input.medicineId.toLowerCase(),
      lowerBatchNo: input.batchNumber.toLowerCase(),
    }
  );

  if (!existingBatchCheck.ok) {
    return NextResponse.json(
      {
        error: existingBatchCheck.error,
        code: existingBatchCheck.code,
        statusCode: existingBatchCheck.status,
      },
      { status: existingBatchCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  if (existingBatchCheck.result?._id) {
    return NextResponse.json(
      {
        error: `Medicine ID "${input.medicineId}" with Batch Number "${input.batchNumber}" already exists.`,
        code: 'DUPLICATE_MEDICINE_BATCH',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  // Verify the linked supplier document exists in Sanity and is active
  const supplierCheck = await executeSanityGroqQuery<{
    _id: string;
    status?: string;
  } | null>(
    `*[_type == "supplier" && _id == $supplierId][0]{ _id, status }`,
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

  if (String(supplierCheck.result.status || '').trim().toLowerCase() === 'inactive') {
    return NextResponse.json(
      {
        error: 'Cannot assign an inactive supplier to a new medicine batch.',
        code: 'INACTIVE_SUPPLIER',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const sampleRes = await executeSanityGroqQuery<Array<{ status?: unknown }>>(
    `*[_type == "medicine"][0..9]{ status }`
  );
  const conventions = detectMedicineStatusConventions(
    sampleRes.ok && Array.isArray(sampleRes.result) ? sampleRes.result : []
  );

  const resolvedStatus =
    input.status ||
    computeSanityMedicineStatus({
      conventions,
      currentQuantity: input.currentQuantity,
      minimumStockThreshold: input.minimumStockThreshold,
      expiryDate: input.expiryDate,
    });

  // Deterministic composite _id + Sanity `create` enforces atomic duplicate protection under concurrency
  const deterministicId = buildDeterministicMedicineDocId(
    input.medicineId,
    input.batchNumber
  );

  const newDocument: Record<string, unknown> = {
    _id: deterministicId,
    _type: 'medicine',
    medicineId: input.medicineId,
    medicineName: input.medicineName,
    category: input.category,
    batchNumber: input.batchNumber,
    supplier: {
      _type: 'reference',
      _ref: input.supplierRefId,
    },
    unit: input.unit,
    unitPrice: input.unitPrice,
    currentQuantity: input.currentQuantity,
    minimumStockThreshold: input.minimumStockThreshold,
    expiryDate: input.expiryDate,
    status: resolvedStatus,
  };

  const mutation = await mutateSanityDocuments([{ create: newDocument }]);
  if (!mutation.ok) {
    const isDuplicate = mutation.code === 'SANITY_CONFLICT' || mutation.status === 409;
    return NextResponse.json(
      {
        error: isDuplicate
          ? `Medicine ID "${input.medicineId}" with Batch Number "${input.batchNumber}" already exists.`
          : mutation.error,
        code: isDuplicate ? 'DUPLICATE_MEDICINE_BATCH' : mutation.code,
        statusCode: isDuplicate ? 409 : mutation.status,
      },
      { status: isDuplicate ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Medicine batch saved successfully.',
      batch: mutation.document,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
