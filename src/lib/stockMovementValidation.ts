import crypto from 'node:crypto';
import { getDaysUntilExpiry, isMedicineStatusInactive } from './medicineAlerts';
import type { RawSanityMovementType } from '../types/pharmacy';

export const MAX_STOCK_MOVEMENT_BODY_BYTES = 16 * 1024; // 16 KB
export const MAX_STOCK_QUANTITY = 10_000_000;

export const VALID_STOCK_MOVEMENT_TYPES: readonly RawSanityMovementType[] = [
  'stockIn',
  'stockOut',
  'adjustmentIncrease',
  'adjustmentDecrease',
] as const;

const VALID_MOVEMENT_TYPE_SET = new Set<string>(VALID_STOCK_MOVEMENT_TYPES);
const REQUEST_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const SANITY_DOC_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const CREATE_MOVEMENT_ALLOWED_KEYS = new Set([
  'requestId',
  'medicineDocId',
  'movementType',
  'quantity',
  'expectedRev',
  'referenceNumber',
  'supplierRefId',
  'notes',
]);

export type MovementValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 409 | 413; code: string; error: string };

export interface ValidatedStockMovementCreateInput {
  requestId: string;
  medicineDocId: string;
  movementType: RawSanityMovementType;
  quantity: number;
  expectedRev?: string;
  referenceNumber?: string;
  supplierRefId?: string;
  notes?: string;
}

export async function parseBoundedMovementJsonBody(
  req: Request,
  maxBytes = MAX_STOCK_MOVEMENT_BODY_BYTES
): Promise<MovementValidationResult<Record<string, unknown>>> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (!Number.isNaN(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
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
      code: 'INVALID_REQUEST',
      error: 'Unable to read request body.',
    };
  }

  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REQUEST',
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
      code: 'INVALID_REQUEST',
      error: 'Malformed JSON request body.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REQUEST',
      error: 'Request body must be a JSON object.',
    };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

/**
 * Generates an idempotent Sanity document ID from the client requestId so
 * duplicate submissions or network retries cannot mutate stock twice.
 */
export function buildDeterministicMovementDocId(requestId: string): string {
  const normalized = requestId.trim();
  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
  return `stockMovement-req-${digest}`;
}

export function isIncreasingMovementType(movementType: RawSanityMovementType): boolean {
  return movementType === 'stockIn' || movementType === 'adjustmentIncrease';
}

export function isDecreasingMovementType(movementType: RawSanityMovementType): boolean {
  return movementType === 'stockOut' || movementType === 'adjustmentDecrease';
}

export function validateCreateStockMovementInput(
  body: Record<string, unknown>
): MovementValidationResult<ValidatedStockMovementCreateInput> {
  const unexpected = Object.keys(body).filter(
    (k) => !CREATE_MOVEMENT_ALLOWED_KEYS.has(k)
  );
  if (unexpected.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: `Unexpected or disallowed field(s): ${unexpected.join(', ')}.`,
    };
  }

  if (typeof body.requestId !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'A valid requestId string is required for idempotent submission.',
    };
  }
  const requestId = body.requestId.trim();
  if (!REQUEST_ID_REGEX.test(requestId)) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error:
        'requestId must be 8–64 characters starting with a letter or number (letters, numbers, hyphens, underscores only).',
    };
  }

  if (typeof body.medicineDocId !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Medicine batch selection is required.',
    };
  }
  const medicineDocId = body.medicineDocId.trim();
  if (
    !medicineDocId ||
    !SANITY_DOC_ID_REGEX.test(medicineDocId) ||
    medicineDocId.startsWith('drafts.')
  ) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Invalid medicine batch document identifier.',
    };
  }

  if (typeof body.movementType !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Movement type is required.',
    };
  }
  const movementType = body.movementType.trim();
  if (!VALID_MOVEMENT_TYPE_SET.has(movementType)) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: `Movement type must be one of: ${VALID_STOCK_MOVEMENT_TYPES.join(', ')}.`,
    };
  }

  if (typeof body.quantity !== 'number' || !Number.isFinite(body.quantity)) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Quantity must be a positive whole integer.',
    };
  }
  if (!Number.isInteger(body.quantity) || body.quantity < 1) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Quantity must be a positive whole integer greater than 0.',
    };
  }
  if (body.quantity > MAX_STOCK_QUANTITY) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: `Quantity cannot exceed ${MAX_STOCK_QUANTITY}.`,
    };
  }

  let expectedRev: string | undefined;
  if (body.expectedRev !== undefined && body.expectedRev !== null) {
    if (typeof body.expectedRev !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'expectedRev must be a string when provided.',
      };
    }
    const trimmedRev = body.expectedRev.trim();
    if (trimmedRev.length > 0) {
      if (trimmedRev.length > 128) {
        return {
          ok: false,
          status: 400,
          code: 'VALIDATION_ERROR',
          error: 'Invalid expectedRev revision token.',
        };
      }
      expectedRev = trimmedRev;
    }
  }

  let referenceNumber: string | undefined;
  if (body.referenceNumber !== undefined && body.referenceNumber !== null) {
    if (typeof body.referenceNumber !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Reference Number must be a string.',
      };
    }
    const trimmedRef = body.referenceNumber.trim();
    if (trimmedRef.length > 64) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Reference Number must be 64 characters or fewer.',
      };
    }
    if (trimmedRef.length > 0) {
      referenceNumber = trimmedRef;
    }
  }

  let supplierRefId: string | undefined;
  if (body.supplierRefId !== undefined && body.supplierRefId !== null) {
    if (typeof body.supplierRefId !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Supplier reference identifier must be a string.',
      };
    }
    const trimmedSup = body.supplierRefId.trim();
    if (trimmedSup.length > 0) {
      if (!SANITY_DOC_ID_REGEX.test(trimmedSup) || trimmedSup.startsWith('drafts.')) {
        return {
          ok: false,
          status: 400,
          code: 'VALIDATION_ERROR',
          error: 'Invalid Supplier reference identifier.',
        };
      }
      supplierRefId = trimmedSup;
    }
  }

  let notes: string | undefined;
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Reason / Notes must be a string.',
      };
    }
    const trimmedNotes = body.notes.trim();
    if (trimmedNotes.length > 500) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: 'Reason / Notes must be 500 characters or fewer.',
      };
    }
    if (trimmedNotes.length > 0) {
      notes = trimmedNotes;
    }
  }

  return {
    ok: true,
    data: {
      requestId,
      medicineDocId,
      movementType: movementType as RawSanityMovementType,
      quantity: body.quantity,
      expectedRev,
      referenceNumber,
      supplierRefId,
      notes,
    },
  };
}

export interface ExistingMedicineForMovement {
  _id: string;
  _rev?: string;
  medicineId?: string;
  medicineName?: string;
  batchNumber?: string;
  unit?: string;
  currentQuantity?: unknown;
  minimumStockThreshold?: unknown;
  expiryDate?: unknown;
  status?: unknown;
}

export interface StockTransitionOutcome {
  previousQuantity: number;
  newQuantity: number;
  minimumStockThreshold: number;
  expiryDate: string;
}

/**
 * Enforces all server-side stock movement business rules against the loaded
 * Sanity medicine batch before constructing the atomic Sanity transaction.
 */
export function evaluateStockMovementTransition(params: {
  medicine: ExistingMedicineForMovement;
  movementType: RawSanityMovementType;
  quantity: number;
  expectedRev?: string;
  referenceDateStr?: string;
}): MovementValidationResult<StockTransitionOutcome> {
  const { medicine, movementType, quantity, expectedRev, referenceDateStr } = params;

  if (expectedRev && medicine._rev && expectedRev !== medicine._rev) {
    return {
      ok: false,
      status: 409,
      code: 'CONCURRENT_MODIFICATION',
      error:
        'This medicine batch was updated concurrently. Stock levels have changed—please refresh and review current stock before submitting.',
    };
  }

  if (isMedicineStatusInactive(medicine.status)) {
    return {
      ok: false,
      status: 400,
      code: 'INACTIVE_BATCH',
      error: 'Cannot record stock movements for an inactive medicine batch.',
    };
  }

  const rawQty = medicine.currentQuantity;
  const previousQuantity =
    rawQty !== undefined && rawQty !== null && rawQty !== '' ? Number(rawQty) : NaN;
  if (
    !Number.isFinite(previousQuantity) ||
    !Number.isInteger(previousQuantity) ||
    previousQuantity < 0
  ) {
    return {
      ok: false,
      status: 409,
      code: 'INVALID_BATCH_STATE',
      error:
        'Selected medicine batch has an invalid stored stock quantity. Please review the batch record before moving stock.',
    };
  }

  const daysUntilExpiry = getDaysUntilExpiry(medicine.expiryDate, referenceDateStr);
  if (movementType === 'stockOut' && daysUntilExpiry !== null && daysUntilExpiry < 0) {
    return {
      ok: false,
      status: 400,
      code: 'EXPIRED_BATCH_STOCK_OUT',
      error:
        'Stock OUT is blocked for expired batches. Quarantined expired stock cannot be dispensed.',
    };
  }

  const decreasing = isDecreasingMovementType(movementType);
  const newQuantity = decreasing
    ? previousQuantity - quantity
    : previousQuantity + quantity;

  if (newQuantity < 0) {
    return {
      ok: false,
      status: 400,
      code: 'INSUFFICIENT_STOCK',
      error: `Insufficient stock: requested decrease of ${quantity} exceeds available stock of ${previousQuantity}.`,
    };
  }

  if (newQuantity > MAX_STOCK_QUANTITY) {
    return {
      ok: false,
      status: 400,
      code: 'QUANTITY_OVERFLOW',
      error: `Resulting stock quantity (${newQuantity}) exceeds maximum allowed limit (${MAX_STOCK_QUANTITY}).`,
    };
  }

  const rawThresh = medicine.minimumStockThreshold;
  const parsedThresh =
    rawThresh !== undefined && rawThresh !== null && rawThresh !== ''
      ? Number(rawThresh)
      : 0;
  const minimumStockThreshold =
    Number.isFinite(parsedThresh) && parsedThresh >= 0 ? parsedThresh : 0;

  const expiryDate =
    typeof medicine.expiryDate === 'string' ? medicine.expiryDate.trim() : '';

  return {
    ok: true,
    data: {
      previousQuantity,
      newQuantity,
      minimumStockThreshold,
      expiryDate,
    },
  };
}

export function detectStockMovementAdminField(
  samples: Array<Record<string, unknown>>
): 'performedBy' | 'recordedBy' | 'createdBy' | null {
  for (const doc of samples) {
    if (!doc || typeof doc !== 'object') continue;
    if (typeof doc.performedBy === 'string' && doc.performedBy.trim()) {
      return 'performedBy';
    }
    if (typeof doc.recordedBy === 'string' && doc.recordedBy.trim()) {
      return 'recordedBy';
    }
    if (typeof doc.createdBy === 'string' && doc.createdBy.trim()) {
      return 'createdBy';
    }
  }
  return null;
}

export function formatMovementNotesWithAdmin(params: {
  userNotes?: string;
  adminEmail: string;
  includeAdminInNotes: boolean;
}): string | undefined {
  const cleanNotes = params.userNotes?.trim();
  if (!params.includeAdminInNotes) {
    return cleanNotes || undefined;
  }
  const attribution = `Recorded by ${params.adminEmail}`;
  if (!cleanNotes) {
    return attribution;
  }
  const combined = `${cleanNotes} (${attribution})`;
  return combined.slice(0, 600);
}
