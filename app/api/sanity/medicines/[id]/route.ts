import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../../src/lib/sanityClient';
import {
  computeSanityMedicineStatus,
  detectMedicineStatusConventions,
  parseBoundedMedicineJsonBody,
  validateMedicineDocId,
  validateUpdateMedicineInput,
} from '../../../../../src/lib/medicineValidation';
import { isMedicineStatusInactive } from '../../../../../src/lib/medicineAlerts';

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
  const idValidation = validateMedicineDocId(rawId);
  if (!idValidation.ok) {
    return NextResponse.json(
      { error: idValidation.error, code: 'INVALID_REQUEST' },
      { status: idValidation.status, headers: NO_STORE_HEADERS }
    );
  }
  const docId = idValidation.data;

  const bodyRes = await parseBoundedMedicineJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateUpdateMedicineInput(bodyRes.data);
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
    medicineId?: string;
    batchNumber?: string;
    currentQuantity?: number;
    minimumStockThreshold?: number;
    expiryDate?: string;
    status?: string;
    supplier?: { _ref?: string; _type?: string } | null;
  } | null>(
    `*[_type == "medicine" && _id == $id][0]{
      _id,
      _rev,
      medicineId,
      batchNumber,
      currentQuantity,
      minimumStockThreshold,
      expiryDate,
      status,
      supplier
    }`,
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

  if (updates._rev && existingDoc._rev && updates._rev !== existingDoc._rev) {
    return NextResponse.json(
      {
        error:
          'This medicine batch record was modified concurrently. Please refresh inventory and try again.',
        code: 'CONCURRENT_MODIFICATION',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const effectiveMedicineId = updates.medicineId ?? (existingDoc.medicineId || '').trim();
  const effectiveBatchNumber =
    updates.batchNumber ?? (existingDoc.batchNumber || '').trim();

  if (
    effectiveMedicineId.toLowerCase() !== (existingDoc.medicineId || '').trim().toLowerCase() ||
    effectiveBatchNumber.toLowerCase() !== (existingDoc.batchNumber || '').trim().toLowerCase()
  ) {
    const duplicateCheck = await executeSanityGroqQuery<{ _id: string } | null>(
      `*[_type == "medicine" && lower(medicineId) == $lowerMedId && lower(batchNumber) == $lowerBatchNo && _id != $id][0]{ _id }`,
      {
        lowerMedId: effectiveMedicineId.toLowerCase(),
        lowerBatchNo: effectiveBatchNumber.toLowerCase(),
        id: docId,
      }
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
          error: `Medicine ID "${effectiveMedicineId}" with Batch Number "${effectiveBatchNumber}" is already assigned to another batch.`,
          code: 'DUPLICATE_MEDICINE_BATCH',
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (updates.supplierRefId) {
    const supplierCheck = await executeSanityGroqQuery<{
      _id: string;
      status?: string;
    } | null>(
      `*[_type == "supplier" && _id == $supplierId][0]{ _id, status }`,
      { supplierId: updates.supplierRefId }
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

    const isChangingSupplier =
      updates.supplierRefId !== (existingDoc.supplier?._ref || '');
    if (
      isChangingSupplier &&
      String(supplierCheck.result.status || '').trim().toLowerCase() === 'inactive'
    ) {
      return NextResponse.json(
        {
          error: 'Cannot reassign a medicine batch to an inactive supplier.',
          code: 'INACTIVE_SUPPLIER',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const setFields: Record<string, unknown> = {};
  if (updates.medicineId !== undefined) setFields.medicineId = updates.medicineId;
  if (updates.medicineName !== undefined) setFields.medicineName = updates.medicineName;
  if (updates.category !== undefined) setFields.category = updates.category;
  if (updates.batchNumber !== undefined) setFields.batchNumber = updates.batchNumber;
  if (updates.unit !== undefined) setFields.unit = updates.unit;
  if (updates.unitPrice !== undefined) setFields.unitPrice = updates.unitPrice;
  if (updates.minimumStockThreshold !== undefined) {
    setFields.minimumStockThreshold = updates.minimumStockThreshold;
  }
  if (updates.expiryDate !== undefined) setFields.expiryDate = updates.expiryDate;
  if (updates.supplierRefId !== undefined) {
    setFields.supplier = {
      _type: 'reference',
      _ref: updates.supplierRefId,
    };
  }

  if (updates.status !== undefined) {
    setFields.status = updates.status;
  } else if (
    !isMedicineStatusInactive(existingDoc.status) &&
    (updates.minimumStockThreshold !== undefined || updates.expiryDate !== undefined)
  ) {
    const sampleRes = await executeSanityGroqQuery<Array<{ status?: unknown }>>(
      `*[_type == "medicine"][0..9]{ status }`
    );
    const samples = [
      existingDoc,
      ...(sampleRes.ok && Array.isArray(sampleRes.result) ? sampleRes.result : []),
    ];
    const conventions = detectMedicineStatusConventions(samples);
    if (conventions.mode === 'stock-labels') {
      setFields.status = computeSanityMedicineStatus({
        conventions,
        currentQuantity: Number(existingDoc.currentQuantity ?? 0),
        minimumStockThreshold:
          updates.minimumStockThreshold ?? Number(existingDoc.minimumStockThreshold ?? 0),
        expiryDate: updates.expiryDate ?? String(existingDoc.expiryDate || ''),
      });
    }
  }

  if (Object.keys(setFields).length === 0) {
    return NextResponse.json(
      {
        error: 'No applicable medicine batch changes were detected.',
        code: 'VALIDATION_ERROR',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const patchOp: Record<string, unknown> = {
    id: docId,
    set: setFields,
  };
  const targetRevision = updates._rev || existingDoc._rev;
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
      message: 'Medicine batch updated successfully.',
      batch: mutation.document,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
