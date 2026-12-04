import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../../src/lib/sanityClient';
import {
  detectEmployeeSchemaConventions,
  mapOrgTypeToSanity,
  mapStatusToSanity,
  parseBoundedEmployeeJsonBody,
  validateEmployeeDocId,
  validateUpdateEmployeeInput,
} from '../../../../../src/lib/employeeValidation';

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
  const idValidation = validateEmployeeDocId(rawId);
  if (!idValidation.ok) {
    return NextResponse.json(
      { error: idValidation.error, code: 'INVALID_REQUEST' },
      { status: idValidation.status, headers: NO_STORE_HEADERS }
    );
  }
  const docId = idValidation.data;

  const bodyRes = await parseBoundedEmployeeJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateUpdateEmployeeInput(bodyRes.data);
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
    employeeId?: string;
    organizationType?: string;
    status?: string;
    relatedSupplier?: { _ref?: string; _type?: string } | null;
  } | null>(
    `*[_type == "employee" && _id == $id][0]{ _id, _rev, employeeId, organizationType, status, relatedSupplier }`,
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
      { error: 'Employee record not found.', code: 'NOT_FOUND' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (updates._rev && existingDoc._rev && updates._rev !== existingDoc._rev) {
    return NextResponse.json(
      {
        error:
          'This employee record was modified concurrently. Please refresh the employee list and try again.',
        code: 'CONCURRENT_MODIFICATION',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  if (
    updates.employeeId &&
    updates.employeeId.toLowerCase() !== (existingDoc.employeeId || '').trim().toLowerCase()
  ) {
    const duplicateCheck = await executeSanityGroqQuery<{ _id: string } | null>(
      `*[_type == "employee" && lower(employeeId) == $lowerId && _id != $id][0]{ _id }`,
      { lowerId: updates.employeeId.toLowerCase(), id: docId }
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
          error: `Employee ID "${updates.employeeId}" is already assigned to another employee.`,
          code: 'DUPLICATE_EMPLOYEE_ID',
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
  }

  const existingIsSupplier = String(existingDoc.organizationType || '')
    .toLowerCase()
    .includes('supplier');
  const effectiveOrgType =
    updates.organizationType ?? (existingIsSupplier ? 'Supplier' : 'Pharmacy');

  // Determine target supplier reference
  const effectiveSupplierRefId =
    updates.relatedSupplierId !== undefined
      ? updates.relatedSupplierId
      : existingDoc.relatedSupplier?._ref ?? null;

  if (effectiveOrgType === 'Supplier' && !effectiveSupplierRefId) {
    return NextResponse.json(
      {
        error: 'A valid Related Supplier is required for Supplier employees.',
        code: 'VALIDATION_ERROR',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (effectiveOrgType === 'Pharmacy' && updates.relatedSupplierId) {
    return NextResponse.json(
      {
        error: 'Pharmacy employees cannot be linked to a Related Supplier.',
        code: 'VALIDATION_ERROR',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Validate supplier reference against Sanity whenever creating/updating supplier link
  if (effectiveOrgType === 'Supplier' && updates.relatedSupplierId) {
    const supplierCheck = await executeSanityGroqQuery<{ _id: string } | null>(
      `*[_type == "supplier" && _id == $supplierId][0]{ _id }`,
      { supplierId: updates.relatedSupplierId }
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
          error: 'The selected Related Supplier does not exist in Sanity CMS.',
          code: 'INVALID_SUPPLIER_REFERENCE',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const conventions = detectEmployeeSchemaConventions([existingDoc]);

  const setFields: Record<string, unknown> = {};
  const unsetFields: string[] = [];

  if (updates.employeeId !== undefined) setFields.employeeId = updates.employeeId;
  if (updates.fullName !== undefined) setFields.fullName = updates.fullName;
  if (updates.designation !== undefined) setFields.designation = updates.designation;
  if (updates.organizationType !== undefined) {
    setFields.organizationType = mapOrgTypeToSanity(updates.organizationType, conventions);
  }
  if (updates.status !== undefined) {
    setFields.status = mapStatusToSanity(updates.status, conventions);
  }

  if (effectiveOrgType === 'Pharmacy') {
    if (existingDoc.relatedSupplier?._ref || 'relatedSupplierId' in updates) {
      unsetFields.push('relatedSupplier');
    }
  } else if (effectiveOrgType === 'Supplier' && updates.relatedSupplierId) {
    setFields.relatedSupplier = {
      _type: 'reference',
      _ref: updates.relatedSupplierId,
    };
  }

  const optionalKeys = ['phone', 'email', 'joiningDate'] as const;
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

  if (Object.keys(setFields).length === 0 && unsetFields.length === 0) {
    return NextResponse.json(
      {
        error: 'No applicable employee changes were detected.',
        code: 'VALIDATION_ERROR',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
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
          ? 'This employee record was modified concurrently. Please refresh the employee list and try again.'
          : mutation.error,
        code: isConflict ? 'CONCURRENT_MODIFICATION' : mutation.code,
        statusCode: isConflict ? 409 : mutation.status,
      },
      { status: isConflict ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Employee saved successfully.',
      employee: mutation.document,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
