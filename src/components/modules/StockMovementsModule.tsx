import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Search,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  AlertTriangle,
  X,
  Calendar,
  FileText,
  CheckCircle2,
  RefreshCw,
  Loader2,
  Eye,
  Package,
  Building2,
  Clock,
  Info,
  SlidersHorizontal
} from 'lucide-react';
import { StockMovement, MedicineBatchItem, Employee, Supplier, RawSanityMovementType } from '../../types/pharmacy';
import { PharmacyService } from '../../services/pharmacyService';
import { authenticatedFetch } from '../../lib/firebaseClient';
import {
  mapSanityStockMovements,
  formatColomboTimestamp,
  mapSanityMovementType,
} from '../../lib/stockMovements';
import {
  getMedicineUnitLabel,
  mapSanityMedicines,
} from '../../lib/medicineAlerts';

interface StockMovementsProps {
  movements: StockMovement[];
  batches: MedicineBatchItem[];
  employees: Employee[];
  onUpdate: () => void;
  onAuthExpired?: (msg?: string) => void;
}

function generateMovementRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mov-${crypto.randomUUID()}`;
  }
  return `mov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const StockMovementsModule: React.FC<StockMovementsProps> = ({
  batches: initialBatches,
  onUpdate,
  onAuthExpired,
}) => {
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [liveBatches, setLiveBatches] = useState<MedicineBatchItem[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<Supplier[]>([]);
  const [loadingBatches, setLoadingBatches] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = useState<number | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [medicineRefFilter, setMedicineRefFilter] = useState<string>('All');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [viewingMovement, setViewingMovement] = useState<StockMovement | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string>('');
  const submitLockRef = useRef<boolean>(false);

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const onAuthExpiredRef = useRef(onAuthExpired);
  useEffect(() => {
    onAuthExpiredRef.current = onAuthExpired;
  }, [onAuthExpired]);

  const [formData, setFormData] = useState({
    rawMovementType: 'stockIn' as RawSanityMovementType,
    batchDocId: '',
    quantityInput: '10',
    referenceNumber: '',
    supplierRefId: '',
    notes: '',
  });

  const fetchBatchesFromRoute = useCallback(async (): Promise<
    MedicineBatchItem[] | null
  > => {
    setLoadingBatches(true);
    try {
      const res = await authenticatedFetch('/api/sanity/medicines');
      if (!res.ok) return null;
      const medicineArray = await res.json().catch(() => null);
      if (!Array.isArray(medicineArray)) return null;
      const mapped = mapSanityMedicines(medicineArray);
      setLiveBatches(mapped);
      PharmacyService.saveMedicineBatches(mapped);
      onUpdateRef.current();
      return mapped;
    } catch {
      return null;
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  const fetchSuppliersFromRoute = useCallback(async () => {
    try {
      const res = await authenticatedFetch('/api/sanity/suppliers');
      if (!res.ok) return;
      const supplierArray = await res.json().catch(() => null);
      if (!Array.isArray(supplierArray)) return;
      const cleanField = (val: unknown) => {
        if (val === null || val === undefined) return 'Not provided';
        const s = String(val).trim();
        return s.length > 0 ? s : 'Not provided';
      };
      const mapped: Supplier[] = supplierArray.map((item: any, index: number) => ({
        supplierId:
          item.supplierId && String(item.supplierId).trim()
            ? String(item.supplierId).trim()
            : item._id || `SUP00${index + 1}`,
        companyName:
          item.companyName && String(item.companyName).trim()
            ? String(item.companyName).trim()
            : 'Unnamed Supplier',
        contactPerson: cleanField(item.contactPerson),
        phone: cleanField(item.phone),
        email: cleanField(item.email),
        address: cleanField(item.address),
        status:
          item.status && String(item.status).toLowerCase() === 'inactive'
            ? 'inactive'
            : 'active',
        _id: item._id,
        _rev: item._rev,
      }));
      setSupplierOptions(mapped);
    } catch {
      // Keep existing supplier options on transient failure
    }
  }, []);

  const fetchMovementsFromRoute = useCallback(async (): Promise<
    StockMovement[] | null
  > => {
    try {
      const res = await authenticatedFetch('/api/sanity/stock-movements');
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const errCode = typeof errData?.code === 'string' ? errData.code : '';
        const sanitizedMsg =
          errData?.error || `HTTP ${res.status}: Failed to fetch stock movements`;
        const isSanityError =
          errCode === 'SANITY_CONFIG_MISSING' ||
          errCode === 'SANITY_WRITE_CONFIG_MISSING' ||
          errCode === 'SANITY_UPSTREAM_ERROR';

        if (
          !isSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          setMovements([]);
          setLoading(false);
          onAuthExpiredRef.current?.(sanitizedMsg);
          return null;
        }
        setErrorStatusCode(res.status);
        setError(sanitizedMsg);
        setMovements([]);
        setLoading(false);
        return null;
      }

      const movementArray = await res.json();
      const records: any[] = Array.isArray(movementArray) ? movementArray : [];
      const mapped = mapSanityStockMovements(records);

      setMovements(mapped);
      PharmacyService.saveStockMovements(mapped);
      onUpdateRef.current();
      setLoading(false);
      setError(null);
      setErrorStatusCode(null);
      return mapped;
    } catch (err: any) {
      setError(err?.message || 'Server route request failed');
      setMovements([]);
      setLoading(false);
      return null;
    }
  }, []);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setErrorStatusCode(null);
    void fetchMovementsFromRoute();
    void fetchBatchesFromRoute();
    void fetchSuppliersFromRoute();
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchMovementsFromRoute();
        void fetchBatchesFromRoute();
        void fetchSuppliersFromRoute();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchMovementsFromRoute, fetchBatchesFromRoute, fetchSuppliersFromRoute]);

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setErrorMessage(null);
    setTimeout(() => setSuccessMessage(null), 6000);
  };

  const showError = (msg: string) => {
    setErrorMessage(msg);
    setSuccessMessage(null);
    setTimeout(() => setErrorMessage(null), 6000);
  };

  // Build medicine/batch filter options keyed by Sanity reference ID
  const medicineFilterOptions = useMemo(() => {
    const map = new Map<string, { refId: string; label: string }>();
    movements.forEach((m) => {
      const refKey = m.medicineRefId || '__no_ref__';
      if (!map.has(refKey)) {
        const label =
          m.medicineRefId && m.medicineName === 'Medicine unavailable'
            ? `Unresolved (${m.medicineRefId})`
            : !m.medicineRefId
            ? 'Unreferenced Medicine'
            : `${m.medicineName} (${m.medicineId} · Batch: ${m.batchNumber})`;
        map.set(refKey, { refId: refKey, label });
      }
    });
    return Array.from(map.values());
  }, [movements]);

  const hasUnknownTypes = useMemo(
    () =>
      movements.some(
        (m) =>
          !['stockIn', 'stockOut', 'adjustmentIncrease', 'adjustmentDecrease'].includes(
            m.rawMovementType
          )
      ),
    [movements]
  );

  // Filtered movements using search (medicine ID/name, batch number, reference number),
  // rawMovementType, medicineRefId, and Asia/Colombo day boundaries
  const filteredMovements = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return movements.filter((m) => {
      const matchesSearch =
        !term ||
        m.medicineName.toLowerCase().includes(term) ||
        m.medicineId.toLowerCase().includes(term) ||
        m.batchNumber.toLowerCase().includes(term) ||
        m.referenceNo.toLowerCase().includes(term);

      const matchesType =
        typeFilter === 'All'
          ? true
          : typeFilter === 'unknown'
          ? !['stockIn', 'stockOut', 'adjustmentIncrease', 'adjustmentDecrease'].includes(
              m.rawMovementType
            )
          : m.rawMovementType === typeFilter;

      const refKey = m.medicineRefId || '__no_ref__';
      const matchesMedicineRef =
        medicineRefFilter === 'All' || refKey === medicineRefFilter;

      let matchesDate = true;
      if (fromDate || toDate) {
        if (!m.colomboDateKey) {
          matchesDate = false;
        } else {
          if (fromDate && m.colomboDateKey < fromDate) matchesDate = false;
          if (toDate && m.colomboDateKey > toDate) matchesDate = false;
        }
      }

      return matchesSearch && matchesType && matchesMedicineRef && matchesDate;
    });
  }, [movements, searchTerm, typeFilter, medicineRefFilter, fromDate, toDate]);

  // Summaries strictly derived from returned Sanity records
  const summaryStats = useMemo(() => {
    const counts = {
      total: movements.length,
      stockIn: 0,
      stockOut: 0,
      adjustmentIncrease: 0,
      adjustmentDecrease: 0,
      unknown: 0,
    };

    const byUnit = new Map<
      string,
      {
        unit: string;
        added: number;
        removed: number;
        net: number;
        recordCount: number;
      }
    >();

    movements.forEach((m) => {
      switch (m.rawMovementType) {
        case 'stockIn':
          counts.stockIn += 1;
          break;
        case 'stockOut':
          counts.stockOut += 1;
          break;
        case 'adjustmentIncrease':
          counts.adjustmentIncrease += 1;
          break;
        case 'adjustmentDecrease':
          counts.adjustmentDecrease += 1;
          break;
        default:
          counts.unknown += 1;
          break;
      }

      if (m.quantity !== null && Number.isFinite(m.quantity) && m.movementDirection !== 'unknown') {
        const unitKey = m.unit || 'Unit unavailable';
        const current = byUnit.get(unitKey) || {
          unit: unitKey,
          added: 0,
          removed: 0,
          net: 0,
          recordCount: 0,
        };
        current.recordCount += 1;
        if (m.movementDirection === 'increase') {
          current.added += m.quantity;
          current.net += m.quantity;
        } else if (m.movementDirection === 'decrease') {
          current.removed += m.quantity;
          current.net -= m.quantity;
        }
        byUnit.set(unitKey, current);
      }
    });

    return {
      counts,
      unitSummaries: Array.from(byUnit.values()),
    };
  }, [movements]);

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'All' ||
    medicineRefFilter !== 'All' ||
    fromDate !== '' ||
    toDate !== '';

  const clearFilters = () => {
    setSearchTerm('');
    setTypeFilter('All');
    setMedicineRefFilter('All');
    setFromDate('');
    setToDate('');
  };

  const selectableBatches = useMemo(() => {
    const source = liveBatches.length > 0 ? liveBatches : initialBatches || [];
    return [...source]
      .filter((b) => Boolean(b._id))
      .sort((a, b) => {
        const aInactive = Boolean(a.isInactive) || a.status === 'Inactive';
        const bInactive = Boolean(b.isInactive) || b.status === 'Inactive';
        if (aInactive !== bInactive) return aInactive ? 1 : -1;
        return a.medicineName.localeCompare(b.medicineName);
      });
  }, [liveBatches, initialBatches]);

  const selectedBatch = useMemo(() => {
    return (
      selectableBatches.find((b) => b._id === formData.batchDocId) ||
      selectableBatches.find((b) => b.id === formData.batchDocId) ||
      null
    );
  }, [selectableBatches, formData.batchDocId]);

  const handleOpenAdd = () => {
    setModalError(null);
    const nextRequestId = generateMovementRequestId();
    setRequestId(nextRequestId);

    const preferredBatch =
      selectableBatches.find((b) => !b.isInactive && b.status !== 'Inactive') ||
      selectableBatches[0];

    setFormData({
      rawMovementType: 'stockIn',
      batchDocId: preferredBatch?._id || '',
      quantityInput: '10',
      referenceNumber: '',
      supplierRefId: preferredBatch?.supplierDocId || '',
      notes: '',
    });
    setShowAddModal(true);
    void fetchBatchesFromRoute();
    void fetchSuppliersFromRoute();
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;
    setModalError(null);

    if (!selectedBatch || !selectedBatch._id) {
      setModalError('Please select a valid medicine batch from Sanity CMS.');
      return;
    }

    if (selectedBatch.isInactive || selectedBatch.status === 'Inactive') {
      setModalError('Cannot record stock movements for an inactive medicine batch.');
      return;
    }

    const qtyRaw = formData.quantityInput.trim();
    const qtyNum = Number(qtyRaw);
    if (!qtyRaw || !Number.isFinite(qtyNum) || !Number.isInteger(qtyNum) || qtyNum < 1) {
      setModalError('Quantity must be a positive whole integer greater than 0.');
      return;
    }

    const currentQty = Number(selectedBatch.currentQuantity);
    if (!Number.isFinite(currentQty) || currentQty < 0) {
      setModalError('Selected medicine batch has an invalid stored stock quantity.');
      return;
    }

    if (
      formData.rawMovementType === 'stockOut' &&
      (selectedBatch.isExpired || selectedBatch.status === 'Expired')
    ) {
      setModalError(
        'Stock OUT is blocked for expired batches. Quarantined expired stock cannot be dispensed.'
      );
      return;
    }

    const isDecrease =
      formData.rawMovementType === 'stockOut' ||
      formData.rawMovementType === 'adjustmentDecrease';
    if (isDecrease && qtyNum > currentQty) {
      setModalError(
        `Insufficient stock: requested decrease of ${qtyNum} exceeds available stock of ${currentQty} ${getMedicineUnitLabel(selectedBatch.unit)}.`
      );
      return;
    }

    const activeRequestId = requestId || generateMovementRequestId();
    if (!requestId) setRequestId(activeRequestId);

    submitLockRef.current = true;
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        requestId: activeRequestId,
        medicineDocId: selectedBatch._id,
        movementType: formData.rawMovementType,
        quantity: qtyNum,
      };
      if (selectedBatch._rev) {
        payload.expectedRev = selectedBatch._rev;
      }
      if (formData.referenceNumber.trim()) {
        payload.referenceNumber = formData.referenceNumber.trim();
      }
      if (formData.supplierRefId.trim()) {
        payload.supplierRefId = formData.supplierRefId.trim();
      }
      if (formData.notes.trim()) {
        payload.notes = formData.notes.trim();
      }

      const res = await authenticatedFetch('/api/sanity/stock-movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg =
          data?.error || `HTTP ${res.status}: Failed to record stock movement.`;
        const isBusinessOrSanityError =
          errCode.startsWith('SANITY_') ||
          errCode === 'VALIDATION_ERROR' ||
          errCode === 'DUPLICATE_SUBMISSION' ||
          errCode === 'CONCURRENT_MODIFICATION' ||
          errCode === 'INACTIVE_BATCH' ||
          errCode === 'EXPIRED_BATCH_STOCK_OUT' ||
          errCode === 'INSUFFICIENT_STOCK' ||
          errCode === 'QUANTITY_OVERFLOW' ||
          errCode === 'INVALID_BATCH_STATE' ||
          errCode === 'MEDICINE_NOT_FOUND' ||
          errCode === 'INVALID_SUPPLIER_REFERENCE' ||
          errCode === 'INVALID_REQUEST' ||
          errCode === 'PAYLOAD_TOO_LARGE';

        if (
          !isBusinessOrSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          setShowAddModal(false);
          onAuthExpiredRef.current?.(errMsg);
          return;
        }

        if (res.status === 409) {
          await Promise.all([fetchBatchesFromRoute(), fetchMovementsFromRoute()]);
          if (errCode === 'CONCURRENT_MODIFICATION') {
            setRequestId(generateMovementRequestId());
          }
        }

        setModalError(errMsg);
        return;
      }

      const { label, direction } = mapSanityMovementType(formData.rawMovementType);
      const unitLabel = getMedicineUnitLabel(selectedBatch.unit);
      const sign = direction === 'increase' ? '+' : '−';
      const batchName = selectedBatch.medicineName;
      const updatedQtyDisplay =
        typeof data?.newQuantity === 'number'
          ? data.newQuantity
          : isDecrease
            ? currentQty - qtyNum
            : currentQty + qtyNum;

      setShowAddModal(false);
      setModalError(null);
      await Promise.all([fetchBatchesFromRoute(), fetchMovementsFromRoute()]);
      showSuccess(
        `Recorded ${label} (${sign}${qtyNum} ${unitLabel}) for ${batchName}. Updated stock: ${updatedQtyDisplay} ${unitLabel}.`
      );
    } catch (err: any) {
      setModalError(
        err?.message || 'Unable to save stock movement to Sanity CMS.'
      );
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const renderMovementBadge = (m: StockMovement) => {
    switch (m.rawMovementType) {
      case 'stockIn':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'stockOut':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'adjustmentIncrease':
        return 'bg-teal-50 text-teal-700 border-teal-200';
      case 'adjustmentDecrease':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      default:
        return 'bg-rose-50 text-rose-700 border-rose-200';
    }
  };

  return (
    <div className="space-y-6 max-w-full min-w-0">
      {/* Header Actions & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs min-w-0 max-w-full">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Stock Movements & Stock History
            </h2>
            {!loading && !error && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                {summaryStats.counts.total}{' '}
                {summaryStats.counts.total === 1 ? 'Record' : 'Records'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Published stock movement audit history from Sanity CMS. Timestamps displayed in{' '}
            <span className="font-semibold text-slate-700">Asia/Colombo (UTC+05:30)</span>.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-2 w-full sm:w-auto shrink-0 min-w-0">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="Refresh Stock Movements"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleOpenAdd}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-1.5 text-center min-w-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Record Stock Movement</span>
          </button>
        </div>
      </div>

      {/* Upstream Status / Error Banner */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-900 p-4 rounded-2xl text-xs space-y-3 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-rose-900">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Unable to Load Stock Movements{' '}
                {errorStatusCode ? `(HTTP ${errorStatusCode})` : ''}
              </span>
            </div>
            <button
              onClick={handleRefresh}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
          <p className="font-mono bg-white/90 p-2.5 rounded-xl border border-rose-100 text-[11px] text-rose-950 break-words">
            {error}
          </p>
        </div>
      )}

      {/* Success / Error Feedback Banners */}
      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Accurate Summary Strip (Sanity Returned Records Only) */}
      {!loading && !error && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Total Movements */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Sanity Movements
              </span>
              <span className="text-[11px] font-medium text-slate-400">Published</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {summaryStats.counts.total}
              </span>
              {hasActiveFilters && (
                <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                  {filteredMovements.length} matching filter
                </span>
              )}
            </div>
          </div>

          {/* Movement-Type Counts */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block mb-3">
              Movement-Type Counts
            </span>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800">
                <span className="font-medium">Stock In</span>
                <span className="font-bold tabular-nums">{summaryStats.counts.stockIn}</span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800">
                <span className="font-medium">Stock Out</span>
                <span className="font-bold tabular-nums">{summaryStats.counts.stockOut}</span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-800">
                <span className="font-medium">Adj. Increase</span>
                <span className="font-bold tabular-nums">
                  {summaryStats.counts.adjustmentIncrease}
                </span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800">
                <span className="font-medium">Adj. Decrease</span>
                <span className="font-bold tabular-nums">
                  {summaryStats.counts.adjustmentDecrease}
                </span>
              </div>
              {summaryStats.counts.unknown > 0 && (
                <div className="col-span-2 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-800">
                  <span className="font-medium">Unknown Type</span>
                  <span className="font-bold tabular-nums">{summaryStats.counts.unknown}</span>
                </div>
              )}
            </div>
          </div>

          {/* Quantity Totals Separated by Unit */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block mb-3">
              Quantity Totals by Unit
            </span>
            {summaryStats.unitSummaries.length === 0 ? (
              <p className="text-xs text-slate-400">No valid movement quantities returned.</p>
            ) : (
              <div className="space-y-2 max-h-28 overflow-y-auto">
                {summaryStats.unitSummaries.map((u) => (
                  <div
                    key={u.unit}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <span className="font-bold text-slate-800">
                      {getMedicineUnitLabel(u.unit)}
                    </span>
                    <div className="flex items-center gap-2.5 tabular-nums">
                      <span className="text-emerald-700 font-semibold">+{u.added}</span>
                      <span className="text-sky-700 font-semibold">−{u.removed}</span>
                      <span className="text-slate-900 font-bold">
                        Net {u.net > 0 ? `+${u.net}` : u.net < 0 ? `−${Math.abs(u.net)}` : '0'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search */}
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 pointer-events-none">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search medicine ID/name, batch, ref..."
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
            />
          </div>

          {/* Medicine / Batch Filter (keyed by Sanity reference ID) */}
          <div>
            <select
              value={medicineRefFilter}
              onChange={(e) => setMedicineRefFilter(e.target.value)}
              aria-label="Filter by Medicine or Batch"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
            >
              <option value="All">All Medicines & Batches</option>
              {medicineFilterOptions.map((opt) => (
                <option key={opt.refId} value={opt.refId}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Date From (Asia/Colombo) */}
          <div>
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 shrink-0">From:</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From Date (Asia/Colombo)"
                className="w-full bg-transparent text-xs text-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {/* Date To (Asia/Colombo) */}
          <div>
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 shrink-0">To:</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To Date (Asia/Colombo)"
                className="w-full bg-transparent text-xs text-slate-900 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 max-w-full">
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap flex items-center gap-1">
              <SlidersHorizontal className="w-3.5 h-3.5" /> Type:
            </span>
            {[
              { key: 'All', label: 'All' },
              { key: 'stockIn', label: 'Stock In' },
              { key: 'stockOut', label: 'Stock Out' },
              { key: 'adjustmentIncrease', label: 'Adjustment Increase' },
              { key: 'adjustmentDecrease', label: 'Adjustment Decrease' },
              ...(hasUnknownTypes ? [{ key: 'unknown', label: 'Unknown' }] : []),
            ].map((item) => (
              <button
                key={item.key}
                onClick={() => setTypeFilter(item.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === item.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {(fromDate || toDate) && (
              <span className="text-[11px] text-slate-500">
                Date boundaries: <span className="font-semibold">Asia/Colombo</span>
              </span>
            )}
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-600 underline"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area: Loading, Error, Empty, or Table */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center space-y-3 shadow-xs">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-700">
            Fetching stock movements from Sanity CMS...
          </p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-12 text-center space-y-3 shadow-xs">
          <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">
            Stock History Unavailable Due to API Error
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            The request to Sanity CMS did not succeed. Please review the error banner above and click Refresh or Retry.
          </p>
        </div>
      ) : movements.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <FileText className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">
            No Stock Movements Recorded in Sanity CMS
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            There are currently no published stockMovement documents in the production dataset.
          </p>
        </div>
      ) : filteredMovements.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Search className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">
            No Matching Stock Movements
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            No published stock movement records matched your current search or filter criteria.
          </p>
          <button
            onClick={clearFilters}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Movement Type</th>
                  <th className="py-3.5 px-4">Medicine & Batch</th>
                  <th className="py-3.5 px-4">Quantity & Unit</th>
                  <th className="py-3.5 px-4">Supplier</th>
                  <th className="py-3.5 px-4">Reference No.</th>
                  <th className="py-3.5 px-4">Movement Date (Asia/Colombo)</th>
                  <th className="py-3.5 px-4">Notes</th>
                  <th className="py-3.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            m.movementDirection === 'increase'
                              ? 'bg-emerald-100 text-emerald-700'
                              : m.movementDirection === 'decrease'
                              ? 'bg-sky-100 text-sky-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {m.movementDirection === 'increase' ? (
                            <ArrowDownRight className="w-4 h-4" />
                          ) : m.movementDirection === 'decrease' ? (
                            <ArrowUpRight className="w-4 h-4" />
                          ) : (
                            <AlertTriangle className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${renderMovementBadge(
                              m
                            )}`}
                          >
                            {m.movementType}
                          </span>
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5 truncate max-w-[140px]" title={m.id}>
                            ID: {m.id}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div>
                        <span
                          className={`font-bold ${
                            m.medicineName === 'Medicine unavailable'
                              ? 'text-amber-700 italic'
                              : 'text-slate-900'
                          }`}
                        >
                          {m.medicineName}
                        </span>
                        <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                          ID: {m.medicineId} · Batch: {m.batchNumber}
                        </p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold tabular-nums whitespace-nowrap">
                      <span
                        className={
                          m.quantity === null || m.movementDirection === 'unknown'
                            ? 'text-rose-700'
                            : m.movementDirection === 'increase'
                            ? 'text-emerald-700'
                            : 'text-sky-700'
                        }
                      >
                        {m.quantityDisplay}
                      </span>{' '}
                      <span
                        className={`text-[11px] font-medium ${
                          m.unit === 'Unit unavailable' ? 'text-amber-700 italic' : 'text-slate-500'
                        }`}
                      >
                        {m.unit === 'Unit unavailable' ? m.unit : getMedicineUnitLabel(m.unit)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`font-medium ${
                          m.supplierDisplay === 'Supplier unavailable'
                            ? 'text-amber-700 italic'
                            : m.supplierDisplay === 'Not specified'
                            ? 'text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {m.supplierDisplay}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px]">
                      <span
                        className={
                          m.referenceNo === 'Not provided' ? 'text-slate-400 font-sans' : 'text-slate-800 font-semibold'
                        }
                      >
                        {m.referenceNo}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 text-[11px] whitespace-nowrap">
                      {m.timestamp}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 max-w-[180px] truncate" title={m.notes}>
                      <span className={m.notes === 'Not provided' ? 'text-slate-400' : ''}>
                        {m.notes}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => setViewingMovement(m)}
                        className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors inline-flex items-center gap-1"
                        title="View Movement Details"
                      >
                        <Eye className="w-4 h-4" />
                        <span className="sr-only">View details</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>
              Showing <span className="font-semibold text-slate-700">{filteredMovements.length}</span>{' '}
              of <span className="font-semibold text-slate-700">{movements.length}</span> Sanity
              stock movement records
            </span>
            <span className="text-slate-400">
              Immutable audit history · Committed atomically with medicine batch stock in Sanity CMS
            </span>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      {viewingMovement && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                    viewingMovement.movementDirection === 'increase'
                      ? 'bg-emerald-100 text-emerald-700'
                      : viewingMovement.movementDirection === 'decrease'
                      ? 'bg-sky-100 text-sky-700'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  {viewingMovement.movementDirection === 'increase' ? (
                    <ArrowDownRight className="w-5 h-5" />
                  ) : viewingMovement.movementDirection === 'decrease' ? (
                    <ArrowUpRight className="w-5 h-5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                    {viewingMovement.medicineName}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono truncate">
                    Movement ID: {viewingMovement.id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setViewingMovement(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                  <Package className="w-3 h-3" /> Medicine ID
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 font-mono">
                  {viewingMovement.medicineId}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Medicine Name
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingMovement.medicineName}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Batch Number
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 font-mono">
                  {viewingMovement.batchNumber}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Movement Type
                </span>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${renderMovementBadge(
                      viewingMovement
                    )}`}
                  >
                    {viewingMovement.movementType}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    ({viewingMovement.rawMovementType})
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Quantity & Unit
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                  {viewingMovement.quantityDisplay}{' '}
                  {viewingMovement.unit === 'Unit unavailable'
                    ? viewingMovement.unit
                    : getMedicineUnitLabel(viewingMovement.unit)}
                </p>
                {viewingMovement.quantity !== null && (
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Stored magnitude: {viewingMovement.quantity}
                  </p>
                )}
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> Supplier (Movement)
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingMovement.supplierDisplay}
                </p>
                {viewingMovement.supplierDetails?.supplierId && (
                  <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                    Supplier ID: {viewingMovement.supplierDetails.supplierId}
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Movement Date & Time
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingMovement.timestamp}
                </p>
                {viewingMovement.movementDate && (
                  <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                    UTC ISO: {viewingMovement.movementDate}
                  </p>
                )}
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Reference Number
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 font-mono">
                  {viewingMovement.referenceNo}
                </p>
              </div>
              {viewingMovement.performedBy && (
                <div>
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Recorded By (Admin)
                  </span>
                  <p className="text-xs font-bold text-slate-900 mt-0.5 font-mono break-all">
                    {viewingMovement.performedBy}
                  </p>
                </div>
              )}
              <div className={viewingMovement.performedBy ? 'sm:col-span-2' : ''}>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Reason / Notes
                </span>
                <p className="text-xs text-slate-800 mt-0.5 leading-relaxed">
                  {viewingMovement.notes}
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start gap-2.5 text-[11px] text-slate-600">
              <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>
                This is an immutable Sanity CMS audit record. Completed stock movement entries cannot be edited or deleted.
              </span>
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-slate-100">
              <button
                onClick={() => setViewingMovement(null)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Stock Movement Modal (Atomic Sanity Transaction) */}
      {showAddModal && (() => {
        const currentQtyNum = selectedBatch ? Number(selectedBatch.currentQuantity) : NaN;
        const hasValidCurrentQty = Number.isFinite(currentQtyNum) && currentQtyNum >= 0;
        const parsedInputQty = Number(formData.quantityInput.trim());
        const hasValidInputQty =
          formData.quantityInput.trim() !== '' &&
          Number.isFinite(parsedInputQty) &&
          Number.isInteger(parsedInputQty) &&
          parsedInputQty >= 1;
        const isDecrease =
          formData.rawMovementType === 'stockOut' ||
          formData.rawMovementType === 'adjustmentDecrease';
        const projectedQty =
          hasValidCurrentQty && hasValidInputQty
            ? isDecrease
              ? currentQtyNum - parsedInputQty
              : currentQtyNum + parsedInputQty
            : null;
        const isBatchInactive = Boolean(
          selectedBatch && (selectedBatch.isInactive || selectedBatch.status === 'Inactive')
        );
        const isBatchExpiredStockOut = Boolean(
          selectedBatch &&
            formData.rawMovementType === 'stockOut' &&
            (selectedBatch.isExpired || selectedBatch.status === 'Expired')
        );
        const isInsufficient = projectedQty !== null && projectedQty < 0;
        const unitLabel = selectedBatch
          ? getMedicineUnitLabel(selectedBatch.unit)
          : 'Units';

        return (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
            <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Record Stock Movement
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Atomically updates batch stock quantity and creates an immutable audit record in Sanity CMS.
                  </p>
                </div>
                <button
                  onClick={() => !submitting && setShowAddModal(false)}
                  disabled={submitting}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0 disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {modalError && (
                <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl flex items-start gap-2 text-xs font-medium">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="break-words">{modalError}</span>
                </div>
              )}

              <form onSubmit={handleSubmitMovement} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Movement Type *
                  </label>
                  <select
                    value={formData.rawMovementType}
                    disabled={submitting}
                    onChange={(e) => {
                      const nextType = e.target.value as RawSanityMovementType;
                      setModalError(null);
                      setRequestId(generateMovementRequestId());
                      setFormData((prev) => ({
                        ...prev,
                        rawMovementType: nextType,
                        supplierRefId:
                          nextType === 'stockIn'
                            ? selectedBatch?.supplierDocId || prev.supplierRefId
                            : prev.supplierRefId,
                      }));
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-semibold disabled:opacity-60"
                  >
                    <option value="stockIn">Stock In (+)</option>
                    <option value="stockOut">Stock Out (−)</option>
                    <option value="adjustmentIncrease">Adjustment Increase (+)</option>
                    <option value="adjustmentDecrease">Adjustment Decrease (−)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Medicine / Batch *
                  </label>
                  <select
                    required
                    disabled={submitting || (loadingBatches && selectableBatches.length === 0)}
                    value={formData.batchDocId}
                    onChange={(e) => {
                      const nextBatch = selectableBatches.find(
                        (x) => x._id === e.target.value
                      );
                      setModalError(null);
                      setRequestId(generateMovementRequestId());
                      setFormData((prev) => ({
                        ...prev,
                        batchDocId: e.target.value,
                        supplierRefId: nextBatch?.supplierDocId || '',
                      }));
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 font-mono disabled:opacity-60"
                  >
                    <option value="">
                      {loadingBatches
                        ? 'Loading medicine batches...'
                        : 'Select a medicine batch...'}
                    </option>
                    {selectableBatches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.medicineName} (ID: {b.medicineId} · Batch: {b.batchNumber} ·{' '}
                        {b.currentQuantity} {getMedicineUnitLabel(b.unit)}
                        {b.isInactive || b.status === 'Inactive'
                          ? ' · Inactive'
                          : b.isExpired || b.status === 'Expired'
                            ? ' · Expired'
                            : ''}
                        )
                      </option>
                    ))}
                  </select>
                </div>

                {/* Live Current Stock & Projected Balance Card */}
                {selectedBatch && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Current Stock
                        </span>
                        <span className="text-sm font-bold text-slate-900 tabular-nums">
                          {hasValidCurrentQty ? currentQtyNum : selectedBatch.currentQuantity}{' '}
                          {unitLabel}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Batch Status · Expiry
                        </span>
                        <span className="text-xs font-semibold text-slate-700">
                          {selectedBatch.status} · {selectedBatch.expiryDate}
                        </span>
                      </div>
                    </div>

                    {projectedQty !== null && (
                      <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600">
                          Projected Stock After Movement:
                        </span>
                        <span
                          className={`font-bold tabular-nums ${
                            isInsufficient
                              ? 'text-rose-700'
                              : isDecrease
                                ? 'text-sky-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {projectedQty} {unitLabel}
                        </span>
                      </div>
                    )}

                    {isBatchInactive && (
                      <p className="text-[11px] font-semibold text-rose-700">
                        This batch is inactive and cannot accept stock movements.
                      </p>
                    )}
                    {!isBatchInactive && isBatchExpiredStockOut && (
                      <p className="text-[11px] font-semibold text-rose-700">
                        This batch is expired and quarantined. Stock OUT is blocked.
                      </p>
                    )}
                    {!isBatchInactive && !isBatchExpiredStockOut && isInsufficient && (
                      <p className="text-[11px] font-semibold text-rose-700">
                        Requested decrease exceeds available stock ({currentQtyNum} {unitLabel}).
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Quantity *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      disabled={submitting}
                      value={formData.quantityInput}
                      onChange={(e) => {
                        setModalError(null);
                        setRequestId(generateMovementRequestId());
                        setFormData({
                          ...formData,
                          quantityInput: e.target.value,
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 tabular-nums font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Reference Number
                    </label>
                    <input
                      type="text"
                      maxLength={64}
                      disabled={submitting}
                      value={formData.referenceNumber}
                      onChange={(e) => {
                        setRequestId(generateMovementRequestId());
                        setFormData({ ...formData, referenceNumber: e.target.value });
                      }}
                      placeholder="e.g. PO-2026-001"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier (Optional)
                  </label>
                  <select
                    disabled={submitting}
                    value={formData.supplierRefId}
                    onChange={(e) => {
                      setRequestId(generateMovementRequestId());
                      setFormData({ ...formData, supplierRefId: e.target.value });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 disabled:opacity-60"
                  >
                    <option value="">Not specified</option>
                    {supplierOptions.map((s) => (
                      <option key={s._id || s.supplierId} value={s._id || ''}>
                        {s.supplierId} · {s.companyName}
                        {s.status === 'inactive' ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reason / Notes
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    disabled={submitting}
                    value={formData.notes}
                    onChange={(e) => {
                      setRequestId(generateMovementRequestId());
                      setFormData({ ...formData, notes: e.target.value });
                    }}
                    placeholder="Reason for movement (e.g. Supplier delivery, Dispensed prescription, Damaged write-off)..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 resize-none disabled:opacity-60"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !selectedBatch}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-1.5"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {submitting ? 'Saving Movement...' : 'Confirm Stock Movement'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
