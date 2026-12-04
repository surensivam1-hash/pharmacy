import { MedicineBatchItem } from '../types/pharmacy';

export const EXPIRING_SOON_THRESHOLD_DAYS = 180;
export const PHARMACY_TIMEZONE = 'Asia/Colombo';

export const MEDICINE_CATEGORY_OPTIONS = [
  { title: 'Tablet', value: 'tablet' },
  { title: 'Capsule', value: 'capsule' },
  { title: 'Syrup', value: 'syrup' },
  { title: 'Injection', value: 'injection' },
  { title: 'Cream', value: 'cream' },
  { title: 'Other', value: 'other' },
] as const;

export type MedicineCategoryOption = (typeof MEDICINE_CATEGORY_OPTIONS)[number];
export type MedicineCategoryValue = MedicineCategoryOption['value'];

export const MEDICINE_CATEGORY_VALUES = MEDICINE_CATEGORY_OPTIONS.map(
  (option) => option.value
) as readonly MedicineCategoryValue[];

export const MEDICINE_UNIT_OPTIONS = [
  { title: 'Pieces', value: 'pieces' },
  { title: 'Strips', value: 'strips' },
  { title: 'Bottles', value: 'bottles' },
  { title: 'Boxes', value: 'boxes' },
  { title: 'Vials', value: 'vials' },
] as const;

export type MedicineUnitOption = (typeof MEDICINE_UNIT_OPTIONS)[number];
export type MedicineUnitValue = MedicineUnitOption['value'];

export const MEDICINE_UNIT_VALUES = MEDICINE_UNIT_OPTIONS.map(
  (option) => option.value
) as readonly MedicineUnitValue[];

export function normalizeMedicineCategoryOption(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'not provided') return '';
  const match = MEDICINE_CATEGORY_OPTIONS.find(
    (option) =>
      option.value.toLowerCase() === trimmed ||
      option.title.toLowerCase() === trimmed
  );
  return match ? match.value : '';
}

export function normalizeMedicineUnitOption(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'not provided') return '';
  const match = MEDICINE_UNIT_OPTIONS.find(
    (option) =>
      option.value.toLowerCase() === trimmed ||
      option.title.toLowerCase() === trimmed
  );
  return match ? match.value : '';
}

export function getMedicineCategoryLabel(raw: unknown): string {
  if (typeof raw !== 'string') return 'Not provided';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'not provided') return 'Not provided';
  const match = MEDICINE_CATEGORY_OPTIONS.find(
    (option) =>
      option.value.toLowerCase() === trimmed.toLowerCase() ||
      option.title.toLowerCase() === trimmed.toLowerCase()
  );
  return match ? match.title : trimmed;
}

export function getMedicineUnitLabel(raw: unknown): string {
  if (typeof raw !== 'string') return 'Not provided';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'not provided') return 'Not provided';
  const match = MEDICINE_UNIT_OPTIONS.find(
    (option) =>
      option.value.toLowerCase() === trimmed.toLowerCase() ||
      option.title.toLowerCase() === trimmed.toLowerCase()
  );
  return match ? match.title : trimmed;
}

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Colombo (UTC+05:30).
 */
export function getColomboTodayDateString(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: PHARMACY_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback below
  }
  return now.toISOString().slice(0, 10);
}

/**
 * Parses a YYYY-MM-DD string (or ISO timestamp prefix) into a UTC midnight epoch
 * timestamp for timezone-safe calendar day comparisons.
 */
export function parseCalendarDateUtcMs(dateValue: unknown): number | null {
  if (typeof dateValue !== 'string') return null;
  const trimmed = dateValue.trim().slice(0, 10);
  if (!ISO_DATE_ONLY_REGEX.test(trimmed)) return null;

  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const utcMs = Date.UTC(y, m - 1, d);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return utcMs;
}

export function getDaysUntilExpiry(
  expiryDate: unknown,
  referenceDateStr: string = getColomboTodayDateString()
): number | null {
  const expMs = parseCalendarDateUtcMs(expiryDate);
  const todayMs = parseCalendarDateUtcMs(referenceDateStr);
  if (expMs === null || todayMs === null) return null;
  return Math.round((expMs - todayMs) / (1000 * 60 * 60 * 24));
}

export function isMedicineStatusInactive(rawStatus: unknown): boolean {
  if (typeof rawStatus !== 'string') return false;
  const normalized = rawStatus.trim().toLowerCase();
  return (
    normalized === 'inactive' ||
    normalized === 'deactivated' ||
    normalized === 'disabled'
  );
}

export interface MedicineBatchAlertEvaluation {
  status:
    | 'Inactive'
    | 'Expired'
    | 'Out of Stock'
    | 'Expiring Soon'
    | 'Low Stock'
    | 'Normal'
    | 'Unavailable';
  isInactive: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isOutOfStock: boolean;
  isLowStock: boolean;
  isAvailableForDispensing: boolean;
  daysUntilExpiry: number | null;
}

/**
 * Evaluates consistent low stock, out-of-stock, expiry, and dispensing availability
 * flags from Sanity batch attributes.
 *
 * Clinical safety rules:
 * - Inactive batches are never available for dispensing and are excluded from active alerts.
 * - Expired batches (daysUntilExpiry < 0) always resolve to "Expired" (quarantined) and
 *   are NEVER marked available for dispensing, even if quantity is low or zero.
 * - Expiring Soon applies when 0 <= daysUntilExpiry <= 180 days on active batches with stock > 0.
 * - Out of Stock applies when active non-expired stock quantity === 0.
 * - Low Stock applies when active non-expired stock 0 < quantity <= minimumStockThreshold.
 */
export function evaluateMedicineBatchAlert(params: {
  currentQuantity: unknown;
  minimumStockThreshold: unknown;
  expiryDate: unknown;
  rawStatus?: unknown;
  referenceDateStr?: string;
}): MedicineBatchAlertEvaluation {
  const isInactive = isMedicineStatusInactive(params.rawStatus);
  const qty =
    params.currentQuantity !== undefined &&
    params.currentQuantity !== null &&
    params.currentQuantity !== ''
      ? Number(params.currentQuantity)
      : NaN;
  const thresh =
    params.minimumStockThreshold !== undefined &&
    params.minimumStockThreshold !== null &&
    params.minimumStockThreshold !== ''
      ? Number(params.minimumStockThreshold)
      : 0;
  const safeThresh = Number.isFinite(thresh) && thresh >= 0 ? thresh : 0;
  const daysUntilExpiry = getDaysUntilExpiry(
    params.expiryDate,
    params.referenceDateStr
  );

  if (isInactive) {
    return {
      status: 'Inactive',
      isInactive: true,
      isExpired: false,
      isExpiringSoon: false,
      isOutOfStock: false,
      isLowStock: false,
      isAvailableForDispensing: false,
      daysUntilExpiry,
    };
  }

  if (!Number.isFinite(qty) || qty < 0) {
    return {
      status: 'Unavailable',
      isInactive: false,
      isExpired: daysUntilExpiry !== null && daysUntilExpiry < 0,
      isExpiringSoon: false,
      isOutOfStock: false,
      isLowStock: false,
      isAvailableForDispensing: false,
      daysUntilExpiry,
    };
  }

  const isExpired = daysUntilExpiry !== null && daysUntilExpiry < 0;
  if (isExpired) {
    return {
      status: 'Expired',
      isInactive: false,
      isExpired: true,
      isExpiringSoon: false,
      isOutOfStock: false,
      isLowStock: false,
      isAvailableForDispensing: false,
      daysUntilExpiry,
    };
  }

  const isOutOfStock = qty === 0;
  if (isOutOfStock) {
    return {
      status: 'Out of Stock',
      isInactive: false,
      isExpired: false,
      isExpiringSoon: false,
      isOutOfStock: true,
      isLowStock: false,
      isAvailableForDispensing: false,
      daysUntilExpiry,
    };
  }

  const isLowStock = qty <= safeThresh;
  const isExpiringSoon =
    daysUntilExpiry !== null &&
    daysUntilExpiry >= 0 &&
    daysUntilExpiry <= EXPIRING_SOON_THRESHOLD_DAYS;

  let status: MedicineBatchAlertEvaluation['status'] = 'Normal';
  if (isExpiringSoon) {
    status = 'Expiring Soon';
  } else if (isLowStock) {
    status = 'Low Stock';
  }

  return {
    status,
    isInactive: false,
    isExpired: false,
    isExpiringSoon,
    isOutOfStock: false,
    isLowStock,
    isAvailableForDispensing: true,
    daysUntilExpiry,
  };
}

export function mapSanityMedicines(records: any[]): MedicineBatchItem[] {
  const cleanField = (val: unknown) => {
    if (val === null || val === undefined) return 'Not provided';
    const s = String(val).trim();
    return s.length > 0 ? s : 'Not provided';
  };

  return records.map((item: any, index: number) => {
    const supplierDocId =
      item.supplierDetails?._id || item.supplier?._ref || '';
    const supplierName =
      item.supplierDetails?.companyName ||
      (item.supplier ? 'Supplier unavailable' : 'Not provided');
    const supplierId =
      item.supplierDetails?.supplierId || item.supplierDetails?._id || '';

    const qty =
      item.currentQuantity !== undefined &&
      item.currentQuantity !== null &&
      item.currentQuantity !== ''
        ? Number(item.currentQuantity)
        : 0;
    const thresh =
      item.minimumStockThreshold !== undefined &&
      item.minimumStockThreshold !== null &&
      item.minimumStockThreshold !== ''
        ? Number(item.minimumStockThreshold)
        : 0;
    const price =
      item.unitPrice !== undefined &&
      item.unitPrice !== null &&
      item.unitPrice !== ''
        ? Number(item.unitPrice)
        : 'Not provided';

    const evaluation = evaluateMedicineBatchAlert({
      currentQuantity: qty,
      minimumStockThreshold: thresh,
      expiryDate: item.expiryDate,
      rawStatus: item.status,
    });

    const rawStatus =
      typeof item.status === 'string' && item.status.trim()
        ? item.status.trim()
        : undefined;

    return {
      id: item._id || item.medicineId || `MED-BAT-00${index + 1}`,
      medicineId:
        item.medicineId && String(item.medicineId).trim()
          ? String(item.medicineId).trim()
          : item._id || `MED00${index + 1}`,
      medicineName:
        item.medicineName && String(item.medicineName).trim()
          ? String(item.medicineName).trim()
          : 'Unnamed Medicine',
      category: cleanField(item.category),
      batchNumber: cleanField(item.batchNumber),
      supplierId,
      supplierDocId,
      supplierName,
      unit: cleanField(item.unit),
      unitPriceLKR:
        typeof price === 'number' && !Number.isNaN(price)
          ? price
          : 'Not provided',
      currentQuantity: Number.isNaN(qty) ? 0 : qty,
      minStockThreshold: Number.isNaN(thresh) ? 0 : thresh,
      expiryDate: cleanField(item.expiryDate),
      status: evaluation.status,
      rawStatus,
      description: rawStatus ? `Status: ${rawStatus}` : undefined,
      supplier: item.supplier,
      supplierDetails: item.supplierDetails,
      _id: item._id,
      _rev: item._rev,
      isInactive: evaluation.isInactive,
      isExpired: evaluation.isExpired,
      isExpiringSoon: evaluation.isExpiringSoon,
      isOutOfStock: evaluation.isOutOfStock,
      isLowStock: evaluation.isLowStock,
      isAvailableForDispensing: evaluation.isAvailableForDispensing,
      daysUntilExpiry: evaluation.daysUntilExpiry,
    };
  });
}
