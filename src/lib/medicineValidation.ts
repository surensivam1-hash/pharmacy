import crypto from 'node:crypto';
import {
  MEDICINE_CATEGORY_OPTIONS,
  MEDICINE_CATEGORY_VALUES,
  MEDICINE_UNIT_OPTIONS,
  MEDICINE_UNIT_VALUES,
} from './medicineAlerts';

export {
  MEDICINE_CATEGORY_OPTIONS,
  MEDICINE_CATEGORY_VALUES,
  MEDICINE_UNIT_OPTIONS,
  MEDICINE_UNIT_VALUES,
};

const ALLOWED_MEDICINE_CATEGORIES = new Set<string>(MEDICINE_CATEGORY_VALUES);
const ALLOWED_MEDICINE_UNITS = new Set<string>(MEDICINE_UNIT_VALUES);

export interface ValidatedMedicineCreateInput {
  medicineId: string;
  medicineName: string;
  category: string;
  batchNumber: string;
  supplierRefId: string;
  unit: string;
  unitPrice: number;
  currentQuantity: number;
  minimumStockThreshold: number;
  expiryDate: string;
  status?: string;
}

export interface ValidatedMedicineUpdateInput {
  medicineId?: string;
  medicineName?: string;
  category?: string;
  batchNumber?: string;
  supplierRefId?: string;
  unit?: string;
  unitPrice?: number;
  minimumStockThreshold?: number;
  expiryDate?: string;
  status?: string;
  _rev?: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; error: string };

export const MAX_MEDICINE_BODY_BYTES = 16 * 1024; // 16 KB

const MEDICINE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;
const BATCH_NUMBER_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$/;
const SANITY_DOC_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const MAX_REASONABLE_VALUE = 10_000_000;

const CREATE_ALLOWED_KEYS = new Set([
  'medicineId',
  'medicineName',
  'category',
  'batchNumber',
  'supplierRefId',
  'unit',
  'unitPrice',
  'currentQuantity',
  'minimumStockThreshold',
  'expiryDate',
  'status',
]);

// Explicitly excludes `currentQuantity` so stock quantities can only change
// via dedicated Stock IN / Stock OUT transactions, never through Edit Batch.
const UPDATE_ALLOWED_KEYS = new Set([
  'medicineId',
  'medicineName',
  'category',
  'batchNumber',
  'supplierRefId',
  'unit',
  'unitPrice',
  'minimumStockThreshold',
  'expiryDate',
  'status',
  '_rev',
]);

const DEACTIVATE_ALLOWED_KEYS = new Set(['_rev']);

export async function parseBoundedMedicineJsonBody(
  req: Request,
  maxBytes = MAX_MEDICINE_BODY_BYTES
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

export function validateMedicineDocId(rawId: string): ValidationResult<string> {
  const trimmed = (rawId || '').trim();
  if (!trimmed || !SANITY_DOC_ID_REGEX.test(trimmed) || trimmed.startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid medicine batch document identifier.',
    };
  }
  return { ok: true, data: trimmed };
}

/**
 * Generates a collision-free deterministic Sanity document ID for a
 * (medicineId, batchNumber) composite key so concurrent POST requests
 * cannot create duplicate batches.
 */
export function buildDeterministicMedicineDocId(
  medicineId: string,
  batchNumber: string
): string {
  const normMed = medicineId.trim().toLowerCase();
  const normBatch = batchNumber.trim().toLowerCase();
  const digest = crypto
    .createHash('sha256')
    .update(`${normMed}\0${normBatch}`)
    .digest('hex')
    .slice(0, 12);

  const cleanMed = medicineId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 32);
  const cleanBatch = batchNumber
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9._-]/g, '_')
    .slice(0, 32);

  return `medicine-${cleanMed}-${cleanBatch}-${digest}`;
}

function findUnexpectedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>
): string[] {
  return Object.keys(obj).filter((k) => !allowed.has(k));
}

function validateMedicineIdValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Medicine ID must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Medicine ID is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 32) {
    return {
      ok: false,
      status: 400,
      error: 'Medicine ID must be between 2 and 32 characters.',
    };
  }
  if (!MEDICINE_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error:
        'Medicine ID must start with a letter or number and contain only letters, numbers, hyphens, or underscores.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateMedicineNameValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Medicine Name must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Medicine Name is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 120) {
    return {
      ok: false,
      status: 400,
      error: 'Medicine Name must be between 2 and 120 characters.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateCategoryValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Category must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Category is required.' };
  }
  if (!ALLOWED_MEDICINE_CATEGORIES.has(trimmed)) {
    return {
      ok: false,
      status: 400,
      error: `Category must be one of the Sanity schema values: ${MEDICINE_CATEGORY_VALUES.join(', ')}.`,
    };
  }
  return { ok: true, data: trimmed };
}

function validateBatchNumberValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Batch Number must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Batch Number is required.' };
  }
  if (trimmed.length < 2 || trimmed.length > 48) {
    return {
      ok: false,
      status: 400,
      error: 'Batch Number must be between 2 and 48 characters.',
    };
  }
  if (!BATCH_NUMBER_REGEX.test(trimmed) || trimmed.toLowerCase().startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error:
        'Batch Number must start with a letter or number and contain only letters, numbers, dots, hyphens, or underscores.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateUnitValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Unit Type must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Unit Type is required.' };
  }
  if (!ALLOWED_MEDICINE_UNITS.has(trimmed)) {
    return {
      ok: false,
      status: 400,
      error: `Unit Type must be one of the Sanity schema values: ${MEDICINE_UNIT_VALUES.join(', ')}.`,
    };
  }
  return { ok: true, data: trimmed };
}

function validateSupplierRefIdValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Supplier reference identifier must be a string.',
    };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Supplier is required.' };
  }
  if (!SANITY_DOC_ID_REGEX.test(trimmed) || trimmed.startsWith('drafts.')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Supplier reference identifier.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateUnitPriceValue(val: unknown): ValidationResult<number> {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return {
      ok: false,
      status: 400,
      error: 'Unit Price (LKR) must be a valid number.',
    };
  }
  if (val <= 0 || val > MAX_REASONABLE_VALUE) {
    return {
      ok: false,
      status: 400,
      error: `Unit Price (LKR) must be greater than 0 and at most ${MAX_REASONABLE_VALUE}.`,
    };
  }
  const rounded = Math.round(val * 100) / 100;
  return { ok: true, data: rounded };
}

function validateNonNegativeInteger(
  val: unknown,
  label: string
): ValidationResult<number> {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return {
      ok: false,
      status: 400,
      error: `${label} must be a valid whole number.`,
    };
  }
  if (!Number.isInteger(val)) {
    return {
      ok: false,
      status: 400,
      error: `${label} must be a whole integer (no decimals).`,
    };
  }
  if (val < 0 || val > MAX_REASONABLE_VALUE) {
    return {
      ok: false,
      status: 400,
      error: `${label} must be between 0 and ${MAX_REASONABLE_VALUE}.`,
    };
  }
  return { ok: true, data: val };
}

function validateExpiryDateValue(val: unknown): ValidationResult<string> {
  if (typeof val !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Expiry Date must use YYYY-MM-DD format.',
    };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Expiry Date is required.' };
  }
  if (!ISO_DATE_REGEX.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error: 'Expiry Date must use YYYY-MM-DD format.',
    };
  }
  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (y < 2000 || y > 2100) {
    return {
      ok: false,
      status: 400,
      error: 'Expiry Date year must be between 2000 and 2100.',
    };
  }
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() + 1 !== m ||
    parsed.getUTCDate() !== d
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Expiry Date is not a valid calendar date.',
    };
  }
  return { ok: true, data: trimmed };
}

function validateOptionalStatusValue(
  val: unknown
): ValidationResult<string | undefined> {
  if (val === undefined || val === null) {
    return { ok: true, data: undefined };
  }
  if (typeof val !== 'string') {
    return { ok: false, status: 400, error: 'Status must be a string.' };
  }
  const trimmed = val.trim();
  if (!trimmed) {
    return { ok: true, data: undefined };
  }
  const normalized = trimmed.toLowerCase();
  const allowed = new Set([
    'active',
    'inactive',
    'in stock',
    'low stock',
    'out of stock',
    'expired',
  ]);
  if (!allowed.has(normalized)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid medicine batch status value.',
    };
  }
  return { ok: true, data: trimmed };
}

export function validateCreateMedicineInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedMedicineCreateInput> {
  const unexpected = findUnexpectedKeys(body, CREATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const medIdRes = validateMedicineIdValue(body.medicineId);
  if (!medIdRes.ok) return medIdRes;

  const medNameRes = validateMedicineNameValue(body.medicineName);
  if (!medNameRes.ok) return medNameRes;

  const categoryRes = validateCategoryValue(body.category);
  if (!categoryRes.ok) return categoryRes;

  const batchRes = validateBatchNumberValue(body.batchNumber);
  if (!batchRes.ok) return batchRes;

  const supplierRes = validateSupplierRefIdValue(body.supplierRefId);
  if (!supplierRes.ok) return supplierRes;

  const unitRes = validateUnitValue(body.unit);
  if (!unitRes.ok) return unitRes;

  const priceRes = validateUnitPriceValue(body.unitPrice);
  if (!priceRes.ok) return priceRes;

  const qtyRes = validateNonNegativeInteger(body.currentQuantity, 'Stock Quantity');
  if (!qtyRes.ok) return qtyRes;

  const threshRes = validateNonNegativeInteger(
    body.minimumStockThreshold,
    'Minimum Stock Level'
  );
  if (!threshRes.ok) return threshRes;

  const expiryRes = validateExpiryDateValue(body.expiryDate);
  if (!expiryRes.ok) return expiryRes;

  const statusRes = validateOptionalStatusValue(body.status);
  if (!statusRes.ok) return statusRes;

  return {
    ok: true,
    data: {
      medicineId: medIdRes.data,
      medicineName: medNameRes.data,
      category: categoryRes.data,
      batchNumber: batchRes.data,
      supplierRefId: supplierRes.data,
      unit: unitRes.data,
      unitPrice: priceRes.data,
      currentQuantity: qtyRes.data,
      minimumStockThreshold: threshRes.data,
      expiryDate: expiryRes.data,
      status: statusRes.data,
    },
  };
}

export function validateUpdateMedicineInput(
  body: Record<string, unknown>
): ValidationResult<ValidatedMedicineUpdateInput> {
  if ('currentQuantity' in body) {
    return {
      ok: false,
      status: 400,
      error:
        'Current Stock Quantity cannot be edited directly. Use Stock IN / Stock OUT workflows to adjust stock.',
    };
  }

  const unexpected = findUnexpectedKeys(body, UPDATE_ALLOWED_KEYS);
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  const output: ValidatedMedicineUpdateInput = {};
  let hasMutableField = false;

  if ('medicineId' in body) {
    const res = validateMedicineIdValue(body.medicineId);
    if (!res.ok) return res;
    output.medicineId = res.data;
    hasMutableField = true;
  }

  if ('medicineName' in body) {
    const res = validateMedicineNameValue(body.medicineName);
    if (!res.ok) return res;
    output.medicineName = res.data;
    hasMutableField = true;
  }

  if ('category' in body) {
    const res = validateCategoryValue(body.category);
    if (!res.ok) return res;
    output.category = res.data;
    hasMutableField = true;
  }

  if ('batchNumber' in body) {
    const res = validateBatchNumberValue(body.batchNumber);
    if (!res.ok) return res;
    output.batchNumber = res.data;
    hasMutableField = true;
  }

  if ('supplierRefId' in body) {
    const res = validateSupplierRefIdValue(body.supplierRefId);
    if (!res.ok) return res;
    output.supplierRefId = res.data;
    hasMutableField = true;
  }

  if ('unit' in body) {
    const res = validateUnitValue(body.unit);
    if (!res.ok) return res;
    output.unit = res.data;
    hasMutableField = true;
  }

  if ('unitPrice' in body) {
    const res = validateUnitPriceValue(body.unitPrice);
    if (!res.ok) return res;
    output.unitPrice = res.data;
    hasMutableField = true;
  }

  if ('minimumStockThreshold' in body) {
    const res = validateNonNegativeInteger(
      body.minimumStockThreshold,
      'Minimum Stock Level'
    );
    if (!res.ok) return res;
    output.minimumStockThreshold = res.data;
    hasMutableField = true;
  }

  if ('expiryDate' in body) {
    const res = validateExpiryDateValue(body.expiryDate);
    if (!res.ok) return res;
    output.expiryDate = res.data;
    hasMutableField = true;
  }

  if ('status' in body) {
    const res = validateOptionalStatusValue(body.status);
    if (!res.ok) return res;
    if (res.data !== undefined) {
      output.status = res.data;
      hasMutableField = true;
    }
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
      error: 'At least one medicine batch field must be provided for update.',
    };
  }

  return { ok: true, data: output };
}

export function validateMedicineDeactivateInput(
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

export interface MedicineStatusConventions {
  mode: 'stock-labels' | 'active-title' | 'active-lower';
  inactiveLiteral: string;
}

/**
 * Infers the live Sanity medicine schema's status style from existing documents
 * so writes match existing Sanity Studio conventions cleanly.
 */
export function detectMedicineStatusConventions(
  samples: Array<{ status?: unknown }>
): MedicineStatusConventions {
  let hasStockLabels = false;
  let hasActiveTitle = false;
  let hasActiveLower = false;

  for (const doc of samples) {
    if (typeof doc.status !== 'string') continue;
    const raw = doc.status.trim();
    const low = raw.toLowerCase();
    if (
      low === 'in stock' ||
      low === 'low stock' ||
      low === 'out of stock' ||
      low === 'expired'
    ) {
      hasStockLabels = true;
    } else if (raw === 'Active' || raw === 'Inactive') {
      hasActiveTitle = true;
    } else if (raw === 'active' || raw === 'inactive') {
      hasActiveLower = true;
    }
  }

  if (hasStockLabels) {
    return { mode: 'stock-labels', inactiveLiteral: 'Inactive' };
  }
  if (hasActiveTitle && !hasActiveLower) {
    return { mode: 'active-title', inactiveLiteral: 'Inactive' };
  }
  if (hasActiveLower && !hasActiveTitle) {
    return { mode: 'active-lower', inactiveLiteral: 'inactive' };
  }
  return { mode: 'stock-labels', inactiveLiteral: 'Inactive' };
}

export function computeSanityMedicineStatus(params: {
  conventions: MedicineStatusConventions;
  currentQuantity: number;
  minimumStockThreshold: number;
  expiryDate: string;
  referenceDateStr?: string;
}): string {
  const { conventions, currentQuantity, minimumStockThreshold, expiryDate } = params;
  if (conventions.mode === 'active-lower') return 'active';
  if (conventions.mode === 'active-title') return 'Active';

  // Sentence-case Sanity stock label matching existing record `In stock`
  const refDate =
    params.referenceDateStr ||
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

  if (expiryDate < refDate) return 'Expired';
  if (currentQuantity === 0) return 'Out of stock';
  if (currentQuantity <= minimumStockThreshold) return 'Low stock';
  return 'In stock';
}
