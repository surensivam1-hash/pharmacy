export type CanonicalEmployeeOrgType = 'Pharmacy' | 'Supplier';
export type CanonicalEmployeeStatus = 'Active' | 'On Leave' | 'Inactive';

export interface ValidatedEmployeeCreateInput {
  employeeId: string;
  fullName: string;
  designation: string;
  organizationType: CanonicalEmployeeOrgType;
  relatedSupplierId?: string;
  phone?: string;
  email?: string;
  joiningDate?: string;
  status: CanonicalEmployeeStatus;
}

export interface ValidatedEmployeeUpdateInput {
  employeeId?: string;
  fullName?: string;
  designation?: string;
  organizationType?: CanonicalEmployeeOrgType;
  relatedSupplierId?: string | null;
  phone?: string | null;
  email?: string | null;
  joiningDate?: string | null;
  status?: CanonicalEmployeeStatus;
  _rev?: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; error: string };

export const MAX_EMPLOYEE_BODY_BYTES = 16 * 1024; // 16 KB

const EMPLOYEE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;
const SANITY_DOC_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_CHARS_REGEX = /^\+?[0-9\s\-()]{7,20}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const CREATE_ALLOWED_KEYS = new Set([
  'employeeId',
  'fullName',
  'designation',
  'organizationType',
  'relatedSupplierId',
  'phone',
  'email',
  'joiningDate',
  'status',
]);

const UPDATE_ALLOWED_KEYS = new Set([
  'employeeId',
  'fullName',
  'designation',
  'organizationType',
  'relatedSupplierId',
  'phone',
  'email',
  'joiningDate',
  'status',
  '_rev',
]);

const DEACTIVATE_ALLOWED_KEYS = new Set(['_rev']);

export async function parseBoundedEmployeeJsonBody(
  req: Request,
  maxBytes = MAX_EMPLOYEE_BODY_BYTES
): Promise<ValidationResult<Record<string, unknown>>> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (!Number.isNaN(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
      };
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Unable to read request body.',
    };
  }

  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Request body must be a non-empty JSON object.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Malformed JSON request body.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: 400,
      error: 'Request body must be a JSON object.',
    };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

export function validateEmployeeDocId(rawId: string): ValidationResult<string> {
  const trimmed = (rawId || '').trim();
  if (!trimmed || !SANITY_DOC_ID_REGEX.test(trimmed) || trimmed.startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid employee document identifier.',
    };
  }
  return { ok: true, data: trimmed };
}

export function buildDeterministicEmployeeDocId(employeeId: string): string {
  return `employee-${employeeId.trim().toUpperCase()}`;
}

function findUnexpectedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>
): string[] {
  return Object.keys(obj).filter((k) => !allowed.has(k));
}

function validateEmployeeIdValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Employee ID must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Employee ID is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 32) {
    return {
      ok: false,
      status: 400,
      error: 'Employee ID must be between 2 and 32 characters.',
    };
  }
  if (!EMPLOYEE_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error:
        'Employee ID must start with a letter or number and contain only letters, numbers, hyphens, or underscores.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateFullNameValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Full Name must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Full Name is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 120) {
    return {
      ok: false,
      status: 400,
      error: 'Full Name must be between 2 and 120 characters.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateDesignationValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Role / Designation must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Role / Designation is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 100) {
    return {
      ok: false,
      status: 400,
      error: 'Role / Designation must be between 2 and 100 characters.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateOrganizationTypeValue(
  val: unknown
): ValidationResult<CanonicalEmployeeOrgType> {
  if (typeof val !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Organization Type must be "Pharmacy" or "Supplier".',
    };
  }
  const normalized = val.trim().toLowerCase();
  if (normalized === 'pharmacy') {
    return { ok: true, data: 'Pharmacy' };
  }
  if (normalized === 'supplier') {
    return { ok: true, data: 'Supplier' };
  }
  return {
    ok: false,
    status: 400,
    error: 'Organization Type must be "Pharmacy" or "Supplier".',
  };
}

function validateEmployeeStatusValue(
  val: unknown
): ValidationResult<CanonicalEmployeeStatus> {
  if (typeof val !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Status must be "Active", "On Leave", or "Inactive".',
    };
  }
  const normalized = val.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (normalized === 'active') {
    return { ok: true, data: 'Active' };
  }
  if (normalized === 'on leave' || normalized === 'onleave') {
    return { ok: true, data: 'On Leave' };
  }
  if (normalized === 'inactive') {
    return { ok: true, data: 'Inactive' };
  }
  return {
    ok: false,
    status: 400,
    error: 'Status must be "Active", "On Leave", or "Inactive".',
  };
}

function validateOptionalEmail(val: unknown): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Email Address must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  if (trimmed.length > 150 || !EMAIL_REGEX.test(trimmed)) {
    return { ok: false, status: 400, error: 'Please provide a valid email address.' };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalPhone(val: unknown): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Phone Number must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (
    !PHONE_ALLOWED_CHARS_REGEX.test(trimmed) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    return {
      ok: false,
      status: 400,
      error:
        'Please provide a valid phone number (7–15 digits, optional +, spaces, hyphens, or parentheses).',
    };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalJoiningDate(val: unknown): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Joining Date must be a YYYY-MM-DD string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  if (!ISO_DATE_REGEX.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error: 'Joining Date must use YYYY-MM-DD format.',
    };
  }
  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() + 1 !== m ||
    parsed.getUTCDate() !== d
  ) {
    return { ok: false, status: 400, error: 'Joining Date is not a valid calendar date.' };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalSupplierDocId(
  val: unknown
): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Related Supplier reference identifier must be a string.',
    };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  if (!SANITY_DOC_ID_REGEX.test(trimmed) || trimmed.startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Related Supplier reference identifier.',
    };
  }
  return { ok: true, data: trimmed };
}

export function validateCreateEmployeeInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedEmployeeCreateInput> {
  const unexpected = findUnexpectedKeys(body, CREATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const empIdRes = validateEmployeeIdValue(body.employeeId);
  if (!empIdRes.ok) return empIdRes;

  const fullNameRes = validateFullNameValue(body.fullName);
  if (!fullNameRes.ok) return fullNameRes;

  const designationRes = validateDesignationValue(body.designation);
  if (!designationRes.ok) return designationRes;

  const orgRes = validateOrganizationTypeValue(body.organizationType);
  if (!orgRes.ok) return orgRes;

  const supplierRefRes = validateOptionalSupplierDocId(body.relatedSupplierId);
  if (!supplierRefRes.ok) return supplierRefRes;

  if (orgRes.data === 'Supplier' && !supplierRefRes.data) {
    return {
      ok: false,
      status: 400,
      error: 'A valid Related Supplier is required for Supplier employees.',
    };
  }
  if (orgRes.data === 'Pharmacy' && supplierRefRes.data) {
    return {
      ok: false,
      status: 400,
      error: 'Pharmacy employees cannot be linked to a Related Supplier.',
    };
  }

  const phoneRes = validateOptionalPhone(body.phone);
  if (!phoneRes.ok) return phoneRes;

  const emailRes = validateOptionalEmail(body.email);
  if (!emailRes.ok) return emailRes;

  const dateRes = validateOptionalJoiningDate(body.joiningDate);
  if (!dateRes.ok) return dateRes;

  let status: CanonicalEmployeeStatus = 'Active';
  if (body.status !== undefined) {
    const statusRes = validateEmployeeStatusValue(body.status);
    if (!statusRes.ok) return statusRes;
    status = statusRes.data;
  }

  return {
    ok: true,
    data: {
      employeeId: empIdRes.data,
      fullName: fullNameRes.data,
      designation: designationRes.data,
      organizationType: orgRes.data,
      relatedSupplierId: orgRes.data === 'Supplier' ? supplierRefRes.data : undefined,
      phone: phoneRes.data,
      email: emailRes.data,
      joiningDate: dateRes.data,
      status,
    },
  };
}

export function validateUpdateEmployeeInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedEmployeeUpdateInput> {
  const unexpected = findUnexpectedKeys(body, UPDATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const output: ValidatedEmployeeUpdateInput = {};
  let hasMutableField = false;

  if ('employeeId' in body) {
    const res = validateEmployeeIdValue(body.employeeId);
    if (!res.ok) return res;
    output.employeeId = res.data;
    hasMutableField = true;
  }

  if ('fullName' in body) {
    const res = validateFullNameValue(body.fullName);
    if (!res.ok) return res;
    output.fullName = res.data;
    hasMutableField = true;
  }

  if ('designation' in body) {
    const res = validateDesignationValue(body.designation);
    if (!res.ok) return res;
    output.designation = res.data;
    hasMutableField = true;
  }

  if ('organizationType' in body) {
    const res = validateOrganizationTypeValue(body.organizationType);
    if (!res.ok) return res;
    output.organizationType = res.data;
    hasMutableField = true;
  }

  if ('relatedSupplierId' in body) {
    const res = validateOptionalSupplierDocId(body.relatedSupplierId);
    if (!res.ok) return res;
    output.relatedSupplierId = res.data ?? null;
    hasMutableField = true;
  }

  if ('phone' in body) {
    const res = validateOptionalPhone(body.phone);
    if (!res.ok) return res;
    output.phone = res.data ?? null;
    hasMutableField = true;
  }

  if ('email' in body) {
    const res = validateOptionalEmail(body.email);
    if (!res.ok) return res;
    output.email = res.data ?? null;
    hasMutableField = true;
  }

  if ('joiningDate' in body) {
    const res = validateOptionalJoiningDate(body.joiningDate);
    if (!res.ok) return res;
    output.joiningDate = res.data ?? null;
    hasMutableField = true;
  }

  if ('status' in body) {
    const res = validateEmployeeStatusValue(body.status);
    if (!res.ok) return res;
    output.status = res.data;
    hasMutableField = true;
  }

  if ('_rev' in body && body._rev !== undefined && body._rev !== null) {
    if (
      typeof body._rev !== 'string' ||
      body._rev.trim().length === 0 ||
      body._rev.length > 128
    ) {
      return { ok: false, status: 400, error: 'Invalid document revision (_rev) token.' };
    }
    output._rev = body._rev.trim();
  }

  if (!hasMutableField) {
    return {
      ok: false,
      status: 400,
      error: 'At least one employee field must be provided for update.',
    };
  }

  return { ok: true, data: output };
}

export function validateEmployeeDeactivateInput(
  body: Record<string, unknown>
): ValidationResult<{ _rev?: string }> {
  const unexpected = findUnexpectedKeys(body, DEACTIVATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  if ('_rev' in body && body._rev !== undefined && body._rev !== null) {
    if (
      typeof body._rev !== 'string' ||
      body._rev.trim().length === 0 ||
      body._rev.length > 128
    ) {
      return { ok: false, status: 400, error: 'Invalid document revision (_rev) token.' };
    }
    return { ok: true, data: { _rev: body._rev.trim() } };
  }

  return { ok: true, data: {} };
}

export interface EmployeeSchemaConventions {
  orgPharmacy: string;
  orgSupplier: string;
  statusActive: string;
  statusOnLeave: string;
  statusInactive: string;
}

/**
 * Infers exact Sanity Studio field casing from existing employee records so
 * newly written values match the live Sanity employee schema without inventing
 * incompatible enum strings.
 */
export function detectEmployeeSchemaConventions(
  samples: Array<{ organizationType?: unknown; status?: unknown }>
): EmployeeSchemaConventions {
  let useTitleCaseOrg = false;
  let useLowerCaseOrg = false;
  let useTitleCaseStatus = false;
  let useLowerCaseStatus = false;
  let onLeaveLiteral: string | null = null;

  for (const doc of samples) {
    if (typeof doc.organizationType === 'string') {
      const val = doc.organizationType.trim();
      if (val === 'Pharmacy' || val === 'Supplier') useTitleCaseOrg = true;
      if (val === 'pharmacy' || val === 'supplier') useLowerCaseOrg = true;
    }
    if (typeof doc.status === 'string') {
      const val = doc.status.trim();
      if (val === 'Active' || val === 'Inactive' || val === 'On Leave') {
        useTitleCaseStatus = true;
      }
      if (val === 'active' || val === 'inactive' || val === 'on leave' || val === 'onLeave') {
        useLowerCaseStatus = true;
      }
      if (val.toLowerCase().replace(/[_-]+/g, ' ') === 'on leave' || val.toLowerCase() === 'onleave') {
        onLeaveLiteral = val;
      }
    }
  }

  const orgTitle = useTitleCaseOrg && !useLowerCaseOrg;
  const statusTitle = useTitleCaseStatus && !useLowerCaseStatus;

  return {
    orgPharmacy: orgTitle ? 'Pharmacy' : 'pharmacy',
    orgSupplier: orgTitle ? 'Supplier' : 'supplier',
    statusActive: statusTitle ? 'Active' : 'active',
    statusInactive: statusTitle ? 'Inactive' : 'inactive',
    statusOnLeave: onLeaveLiteral || (statusTitle ? 'On Leave' : 'on leave'),
  };
}

export function mapOrgTypeToSanity(
  canonical: CanonicalEmployeeOrgType,
  conventions: EmployeeSchemaConventions
): string {
  return canonical === 'Supplier' ? conventions.orgSupplier : conventions.orgPharmacy;
}

export function mapStatusToSanity(
  canonical: CanonicalEmployeeStatus,
  conventions: EmployeeSchemaConventions
): string {
  if (canonical === 'Inactive') return conventions.statusInactive;
  if (canonical === 'On Leave') return conventions.statusOnLeave;
  return conventions.statusActive;
}
