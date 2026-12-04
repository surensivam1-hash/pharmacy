export type SupplierStatus = 'active' | 'inactive';

export interface ValidatedSupplierCreateInput {
  supplierId: string;
  companyName: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  status: SupplierStatus;
}

export interface ValidatedSupplierUpdateInput {
  supplierId?: string;
  companyName?: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  status?: SupplierStatus;
  _rev?: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; error: string };

export const MAX_SUPPLIER_BODY_BYTES = 16 * 1024; // 16 KB

const SUPPLIER_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;
const SANITY_DOC_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_CHARS_REGEX = /^\+?[0-9\s\-()]{7,20}$/;

const CREATE_ALLOWED_KEYS = new Set([
  'supplierId',
  'companyName',
  'contactPerson',
  'phone',
  'email',
  'address',
  'status',
]);

const UPDATE_ALLOWED_KEYS = new Set([
  'supplierId',
  'companyName',
  'contactPerson',
  'phone',
  'email',
  'address',
  'status',
  '_rev',
]);

const DEACTIVATE_ALLOWED_KEYS = new Set(['_rev']);

export async function parseBoundedJsonBody(
  req: Request,
  maxBytes = MAX_SUPPLIER_BODY_BYTES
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

export function validateSanityDocumentId(rawId: string): ValidationResult<string> {
  const trimmed = (rawId || '').trim();
  if (!trimmed || !SANITY_DOC_ID_REGEX.test(trimmed) || trimmed.startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid supplier document identifier.',
    };
  }
  return { ok: true, data: trimmed };
}

export function buildDeterministicSupplierDocId(supplierId: string): string {
  return `supplier-${supplierId.trim().toUpperCase()}`;
}

function findUnexpectedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>
): string[] {
  return Object.keys(obj).filter((k) => !allowed.has(k));
}

function validateSupplierIdValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Supplier ID must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Supplier ID is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 32) {
    return {
      ok: false,
      status: 400,
      error: 'Supplier ID must be between 2 and 32 characters.',
    };
  }
  if (!SUPPLIER_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error:
        'Supplier ID must start with a letter or number and contain only letters, numbers, hyphens, or underscores.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateCompanyNameValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Company Name must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Company Name is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 120) {
    return {
      ok: false,
      status: 400,
      error: 'Company Name must be between 2 and 120 characters.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalText(
  val: unknown,
  fieldLabel: string,
  maxLength: number
): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: `${fieldLabel} must be a string.` };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      status: 400,
      error: `${fieldLabel} must not exceed ${maxLength} characters.`,
    };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalEmail(val: unknown): ValidationResult<string | undefined> {
  const base = validateOptionalText(val, 'Email Address', 150);
  if (!base.ok || !base.data) return base;
  if (!EMAIL_REGEX.test(base.data)) {
    return { ok: false, status: 400, error: 'Please provide a valid email address.' };
  }
  return base;
}

function validateOptionalPhone(val: unknown): ValidationResult<string | undefined> {
  const base = validateOptionalText(val, 'Phone Number', 20);
  if (!base.ok || !base.data) return base;

  const digits = base.data.replace(/\D/g, '');
  if (
    !PHONE_ALLOWED_CHARS_REGEX.test(base.data) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    return {
      ok: false,
      status: 400,
      error:
        'Please provide a valid pharmacy phone number (7–15 digits, optional +, spaces, hyphens, or parentheses).',
    };
  }
  return base;
}

function validateStatusValue(val: unknown): ValidationResult<SupplierStatus> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Status must be "active" or "inactive".' };
  }
  const normalized = val.trim().toLowerCase();
  if (normalized !== 'active' && normalized !== 'inactive') {
    return { ok: false, status: 400, error: 'Status must be "active" or "inactive".' };
  }
  return { ok: true, data: normalized };
}

export function validateCreateSupplierInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedSupplierCreateInput> {
  const unexpected = findUnexpectedKeys(body, CREATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const supplierIdRes = validateSupplierIdValue(body.supplierId);
  if (!supplierIdRes.ok) return supplierIdRes;

  const companyNameRes = validateCompanyNameValue(body.companyName);
  if (!companyNameRes.ok) return companyNameRes;

  const contactRes = validateOptionalText(body.contactPerson, 'Contact Person', 100);
  if (!contactRes.ok) return contactRes;

  const phoneRes = validateOptionalPhone(body.phone);
  if (!phoneRes.ok) return phoneRes;

  const emailRes = validateOptionalEmail(body.email);
  if (!emailRes.ok) return emailRes;

  const addressRes = validateOptionalText(body.address, 'Business Address', 300);
  if (!addressRes.ok) return addressRes;

  let status: SupplierStatus = 'active';
  if (body.status !== undefined) {
    const statusRes = validateStatusValue(body.status);
    if (!statusRes.ok) return statusRes;
    status = statusRes.data;
  }

  return {
    ok: true,
    data: {
      supplierId: supplierIdRes.data,
      companyName: companyNameRes.data,
      contactPerson: contactRes.data,
      phone: phoneRes.data,
      email: emailRes.data,
      address: addressRes.data,
      status,
    },
  };
}

export function validateUpdateSupplierInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedSupplierUpdateInput> {
  const unexpected = findUnexpectedKeys(body, UPDATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const output: ValidatedSupplierUpdateInput = {};
  let hasMutableField = false;

  if ('supplierId' in body) {
    const res = validateSupplierIdValue(body.supplierId);
    if (!res.ok) return res;
    output.supplierId = res.data;
    hasMutableField = true;
  }

  if ('companyName' in body) {
    const res = validateCompanyNameValue(body.companyName);
    if (!res.ok) return res;
    output.companyName = res.data;
    hasMutableField = true;
  }

  if ('contactPerson' in body) {
    const res = validateOptionalText(body.contactPerson, 'Contact Person', 100);
    if (!res.ok) return res;
    output.contactPerson = res.data ?? null;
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

  if ('address' in body) {
    const res = validateOptionalText(body.address, 'Business Address', 300);
    if (!res.ok) return res;
    output.address = res.data ?? null;
    hasMutableField = true;
  }

  if ('status' in body) {
    const res = validateStatusValue(body.status);
    if (!res.ok) return res;
    output.status = res.data;
    hasMutableField = true;
  }

  if ('_rev' in body && body._rev !== undefined && body._rev !== null) {
    if (typeof body._rev !== 'string' || body._rev.trim().length === 0 || body._rev.length > 128) {
      return { ok: false, status: 400, error: 'Invalid document revision (_rev) token.' };
    }
    output._rev = body._rev.trim();
  }

  if (!hasMutableField) {
    return {
      ok: false,
      status: 400,
      error: 'At least one supplier field must be provided for update.',
    };
  }

  return { ok: true, data: output };
}

export function validateDeactivateInput(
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
    if (typeof body._rev !== 'string' || body._rev.trim().length === 0 || body._rev.length > 128) {
      return { ok: false, status: 400, error: 'Invalid document revision (_rev) token.' };
    }
    return { ok: true, data: { _rev: body._rev.trim() } };
  }

  return { ok: true, data: {} };
}
