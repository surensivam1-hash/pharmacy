import { StockMovement } from '../types/pharmacy';

const cleanNonEmpty = (val: unknown): string | null => {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
};

export interface FormattedColomboDate {
  formatted: string;
  dateKey: string | null;
  raw: string | null;
}

export const formatColomboTimestamp = (rawDate: unknown): FormattedColomboDate => {
  const rawStr = cleanNonEmpty(rawDate);
  if (!rawStr) {
    return {
      formatted: 'Timestamp not provided',
      dateKey: null,
      raw: null,
    };
  }

  const parsed = new Date(rawStr);
  if (Number.isNaN(parsed.getTime())) {
    return {
      formatted: 'Invalid timestamp',
      dateKey: null,
      raw: rawStr,
    };
  }

  const formattedDateTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(parsed);

  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);

  return {
    formatted: `${formattedDateTime} (Asia/Colombo, UTC+05:30)`,
    dateKey,
    raw: rawStr,
  };
};

export const mapSanityMovementType = (
  rawType: unknown
): {
  rawMovementType: string;
  label: string;
  direction: 'increase' | 'decrease' | 'unknown';
} => {
  const rawStr = cleanNonEmpty(rawType) || '';
  switch (rawStr) {
    case 'stockIn':
      return { rawMovementType: 'stockIn', label: 'Stock In', direction: 'increase' };
    case 'stockOut':
      return { rawMovementType: 'stockOut', label: 'Stock Out', direction: 'decrease' };
    case 'adjustmentIncrease':
      return {
        rawMovementType: 'adjustmentIncrease',
        label: 'Adjustment Increase',
        direction: 'increase',
      };
    case 'adjustmentDecrease':
      return {
        rawMovementType: 'adjustmentDecrease',
        label: 'Adjustment Decrease',
        direction: 'decrease',
      };
    default:
      return {
        rawMovementType: rawStr || 'unknown',
        label: rawStr ? `Unknown (${rawStr})` : 'Unknown Movement Type',
        direction: 'unknown',
      };
  }
};

export const formatMovementQuantity = (
  rawQty: unknown,
  direction: 'increase' | 'decrease' | 'unknown'
): { quantity: number | null; quantityDisplay: string } => {
  if (rawQty === null || rawQty === undefined || String(rawQty).trim() === '') {
    return {
      quantity: null,
      quantityDisplay: 'Quantity not provided',
    };
  }

  const parsed = typeof rawQty === 'number' ? rawQty : Number(String(rawQty).trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      quantity: null,
      quantityDisplay: 'Invalid quantity',
    };
  }

  if (direction === 'increase') {
    return {
      quantity: parsed,
      quantityDisplay: `+${parsed}`,
    };
  }

  if (direction === 'decrease') {
    return {
      quantity: parsed,
      quantityDisplay: `\u2212${parsed}`,
    };
  }

  return {
    quantity: parsed,
    quantityDisplay: `${parsed} (Direction unknown)`,
  };
};

export const mapSanityStockMovements = (records: any[]): StockMovement[] => {
  if (!Array.isArray(records)) return [];

  return records.map((item: any, index: number) => {
    const stableId = cleanNonEmpty(item?._id) || `MOV-FALLBACK-${index + 1}`;

    const { rawMovementType, label, direction } = mapSanityMovementType(item?.movementType);
    const { quantity, quantityDisplay } = formatMovementQuantity(item?.quantity, direction);
    const dateInfo = formatColomboTimestamp(item?.movementDate);

    const medicineRefId =
      cleanNonEmpty(item?.medicine?._ref) ||
      cleanNonEmpty(item?.medicineDetails?._id) ||
      null;

    const hasMedicineDetails = Boolean(item?.medicineDetails && typeof item.medicineDetails === 'object');
    const medicineName = hasMedicineDetails
      ? cleanNonEmpty(item.medicineDetails.medicineName) || 'Medicine unavailable'
      : 'Medicine unavailable';
    const medicineId = hasMedicineDetails
      ? cleanNonEmpty(item.medicineDetails.medicineId) || 'Not provided'
      : 'Medicine unavailable';
    const batchNumber = hasMedicineDetails
      ? cleanNonEmpty(item.medicineDetails.batchNumber) || 'Not provided'
      : 'Medicine unavailable';
    const unit = hasMedicineDetails
      ? cleanNonEmpty(item.medicineDetails.unit) || 'Unit unavailable'
      : 'Unit unavailable';

    const supplierRefId =
      cleanNonEmpty(item?.supplier?._ref) ||
      cleanNonEmpty(item?.supplierDetails?._id) ||
      null;

    const hasSupplierReference =
      Boolean(item?.supplier && (cleanNonEmpty(item.supplier._ref) || typeof item.supplier === 'string')) ||
      Boolean(item?.supplierDetails && typeof item.supplierDetails === 'object');

    let supplierDisplay = 'Not specified';
    if (hasSupplierReference) {
      const resolvedCompany = cleanNonEmpty(item?.supplierDetails?.companyName);
      supplierDisplay = resolvedCompany || 'Supplier unavailable';
    }

    const referenceNo = cleanNonEmpty(item?.referenceNumber) || 'Not provided';
    const rawNotes = cleanNonEmpty(item?.notes);
    let performedBy =
      cleanNonEmpty(item?.performedBy) ||
      cleanNonEmpty(item?.recordedBy) ||
      cleanNonEmpty(item?.createdBy) ||
      undefined;

    if (!performedBy && rawNotes) {
      const match = rawNotes.match(/Recorded by\s+([^\s)]+@[^\s)]+)/i);
      if (match?.[1]) {
        performedBy = match[1];
      }
    }

    const notes = rawNotes || 'Not provided';

    return {
      id: stableId,
      _id: cleanNonEmpty(item?._id) || undefined,
      rawMovementType,
      movementType: label,
      movementDirection: direction,
      quantity,
      rawQuantity: item?.quantity,
      quantityDisplay,
      unit,
      medicineRefId,
      medicine: item?.medicine ?? null,
      medicineDetails: item?.medicineDetails ?? null,
      medicineId,
      medicineName,
      batchNumber,
      supplierRefId,
      supplier: item?.supplier ?? null,
      supplierDetails: item?.supplierDetails ?? null,
      supplierDisplay,
      supplierOrDepartment: supplierDisplay,
      referenceNo,
      referenceNumber: item?.referenceNumber ?? null,
      movementDate: dateInfo.raw,
      timestamp: dateInfo.formatted,
      colomboDateKey: dateInfo.dateKey,
      performedBy,
      notes,
      isLocalDemo: false,
    };
  });
};
