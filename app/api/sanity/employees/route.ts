import { NextResponse } from 'next/server';
import { requireAdminBearerToken } from '../../../../src/lib/authGuard';
import { NO_STORE_HEADERS } from '../../../../src/lib/firebaseAdmin';
import {
  executeSanityGroqQuery,
  inspectSanityWriteConfiguration,
  mutateSanityDocuments,
} from '../../../../src/lib/sanityClient';
import {
  buildDeterministicEmployeeDocId,
  detectEmployeeSchemaConventions,
  mapOrgTypeToSanity,
  mapStatusToSanity,
  parseBoundedEmployeeJsonBody,
  validateCreateEmployeeInput,
} from '../../../../src/lib/employeeValidation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authCheck = await requireAdminBearerToken(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE_HEADERS }
    );
  }

  const groqQuery = `*[_type == "employee"] | order(fullName asc) {
  _id,
  _rev,
  employeeId,
  fullName,
  phone,
  email,
  designation,
  organizationType,
  relatedSupplier,
  "supplierDetails": relatedSupplier->{
    _id,
    supplierId,
    companyName,
    status
  },
  joiningDate,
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

  const employeeResult = Array.isArray(queryResult.result) ? queryResult.result : [];
  return NextResponse.json(employeeResult, { headers: NO_STORE_HEADERS });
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

  const bodyRes = await parseBoundedEmployeeJsonBody(req);
  if (!bodyRes.ok) {
    return NextResponse.json(
      { error: bodyRes.error, code: 'INVALID_REQUEST' },
      { status: bodyRes.status, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validateCreateEmployeeInput(bodyRes.data);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error, code: 'VALIDATION_ERROR' },
      { status: validated.status, headers: NO_STORE_HEADERS }
    );
  }

  const input = validated.data;

  // Check duplicate Employee ID across all records (active, on leave, and inactive, including legacy UUID docs)
  const existingCheck = await executeSanityGroqQuery<{
    _id: string;
    employeeId?: string;
    status?: string;
  } | null>(
    `*[_type == "employee" && lower(employeeId) == $lowerId][0]{ _id, employeeId, status }`,
    { lowerId: input.employeeId.toLowerCase() }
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
        error: `Employee ID "${input.employeeId}" already exists. Employee ID must be unique.`,
        code: 'DUPLICATE_EMPLOYEE_ID',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  // For Supplier Employees, verify the linked supplier document actually exists in Sanity
  if (input.organizationType === 'Supplier') {
    const supplierCheck = await executeSanityGroqQuery<{
      _id: string;
      status?: string;
    } | null>(
      `*[_type == "supplier" && _id == $supplierId][0]{ _id, status }`,
      { supplierId: input.relatedSupplierId! }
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

  // Inspect existing employee docs to preserve exact schema enum casing
  const sampleRes = await executeSanityGroqQuery<
    Array<{ organizationType?: unknown; status?: unknown }>
  >(`*[_type == "employee"][0..9]{ organizationType, status }`);
  const conventions = detectEmployeeSchemaConventions(
    sampleRes.ok && Array.isArray(sampleRes.result) ? sampleRes.result : []
  );

  // Deterministic document ID + Sanity `create` enforces atomic uniqueness under concurrency
  const deterministicId = buildDeterministicEmployeeDocId(input.employeeId);
  const newDocument: Record<string, unknown> = {
    _id: deterministicId,
    _type: 'employee',
    employeeId: input.employeeId,
    fullName: input.fullName,
    designation: input.designation,
    organizationType: mapOrgTypeToSanity(input.organizationType, conventions),
    status: mapStatusToSanity(input.status, conventions),
  };

  if (input.organizationType === 'Supplier' && input.relatedSupplierId) {
    newDocument.relatedSupplier = {
      _type: 'reference',
      _ref: input.relatedSupplierId,
    };
  }

  if (input.phone !== undefined) newDocument.phone = input.phone;
  if (input.email !== undefined) newDocument.email = input.email;
  if (input.joiningDate !== undefined) newDocument.joiningDate = input.joiningDate;

  const mutation = await mutateSanityDocuments([{ create: newDocument }]);
  if (!mutation.ok) {
    const isDuplicate = mutation.code === 'SANITY_CONFLICT' || mutation.status === 409;
    return NextResponse.json(
      {
        error: isDuplicate
          ? `Employee ID "${input.employeeId}" already exists. Employee ID must be unique.`
          : mutation.error,
        code: isDuplicate ? 'DUPLICATE_EMPLOYEE_ID' : mutation.code,
        statusCode: isDuplicate ? 409 : mutation.status,
      },
      { status: isDuplicate ? 409 : mutation.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      message: 'Employee saved successfully.',
      employee: mutation.document,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
