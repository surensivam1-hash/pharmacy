import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Pill,
  Search,
  Plus,
  Edit3,
  Ban,
  X,
  AlertTriangle,
  Clock,
  Eye,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ShieldAlert,
  RefreshCw,
  Loader2,
  PackageX,
  ShieldCheck,
} from 'lucide-react';
import { MedicineBatchItem, Supplier } from '../../types/pharmacy';
import { PharmacyService } from '../../services/pharmacyService';
import { authenticatedFetch } from '../../lib/firebaseClient';
import {
  EXPIRING_SOON_THRESHOLD_DAYS,
  MEDICINE_CATEGORY_OPTIONS,
  MEDICINE_CATEGORY_VALUES,
  MEDICINE_UNIT_OPTIONS,
  MEDICINE_UNIT_VALUES,
  MedicineCategoryValue,
  MedicineUnitValue,
  getColomboTodayDateString,
  getMedicineCategoryLabel,
  getMedicineUnitLabel,
  mapSanityMedicines,
  normalizeMedicineCategoryOption,
  normalizeMedicineUnitOption,
} from '../../lib/medicineAlerts';

interface MedicineInventoryProps {
  batches: MedicineBatchItem[];
  suppliers: Supplier[];
  onUpdate: () => void;
  onAuthExpired?: (msg?: string) => void;
}

export const MedicineInventoryModule: React.FC<MedicineInventoryProps> = ({
  suppliers: initialSuppliers,
  onUpdate,
  onAuthExpired,
}) => {
  const [batches, setBatches] = useState<MedicineBatchItem[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<Supplier[]>(
    initialSuppliers || []
  );
  const [loadingSuppliers, setLoadingSuppliers] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = useState<number | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [supplierFilter, setSupplierFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 6;

  const [showAddModal, setShowAddModal] = useState(false);
  const [viewingBatch, setViewingBatch] = useState<MedicineBatchItem | null>(null);
  const [editingBatch, setEditingBatch] = useState<MedicineBatchItem | null>(null);
  const [deactivatingBatch, setDeactivatingBatch] = useState<MedicineBatchItem | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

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
    medicineId: '',
    medicineName: '',
    category: MEDICINE_CATEGORY_OPTIONS[0].value as string,
    batchNumber: '',
    supplierRefId: '',
    unit: MEDICINE_UNIT_OPTIONS[0].value as string,
    unitPriceLKR: '100',
    currentQuantity: '100',
    minStockThreshold: '50',
    expiryDate: '2027-12-31',
  });

  const fetchSuppliersForOptions = useCallback(async () => {
    setLoadingSuppliers(true);
    try {
      const res = await authenticatedFetch('/api/sanity/suppliers');
      if (!res.ok) return;
      const supplierArray = await res.json();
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
      // Fall back silently to existing prop list if transient fetch error occurs
    } finally {
      setLoadingSuppliers(false);
    }
  }, []);

  const fetchMedicinesFromRoute = useCallback(async (): Promise<
    MedicineBatchItem[] | null
  > => {
    try {
      const res = await authenticatedFetch('/api/sanity/medicines');
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const errCode = typeof errData?.code === 'string' ? errData.code : '';
        const sanitizedMsg =
          errData?.error || `HTTP ${res.status}: Failed to fetch medicines`;
        const isSanityError =
          errCode === 'SANITY_CONFIG_MISSING' ||
          errCode === 'SANITY_WRITE_CONFIG_MISSING' ||
          errCode === 'SANITY_UPSTREAM_ERROR' ||
          errCode === 'SANITY_CONFLICT';

        if (
          !isSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          setBatches([]);
          setLoading(false);
          onAuthExpiredRef.current?.(sanitizedMsg);
          return null;
        }
        setErrorStatusCode(res.status);
        setError(sanitizedMsg);
        setBatches([]);
        setLoading(false);
        return null;
      }

      const medicineArray = await res.json();
      const records: any[] = Array.isArray(medicineArray) ? medicineArray : [];
      const mappedMeds = mapSanityMedicines(records);

      setBatches(mappedMeds);
      PharmacyService.saveMedicineBatches(mappedMeds);
      onUpdateRef.current();
      setLoading(false);
      setError(null);
      setErrorStatusCode(null);
      return mappedMeds;
    } catch (err: any) {
      setError(err?.message || 'Server route request failed');
      setBatches([]);
      setLoading(false);
      return null;
    }
  }, []);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setErrorStatusCode(null);
    void fetchMedicinesFromRoute();
    void fetchSuppliersForOptions();
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchMedicinesFromRoute();
        void fetchSuppliersForOptions();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchMedicinesFromRoute, fetchSuppliersForOptions]);

  const categories = useMemo(() => {
    const list: Array<{ title: string; value: string }> = [
      ...MEDICINE_CATEGORY_OPTIONS,
    ];
    const seenLower = new Set(list.map((c) => c.value.toLowerCase()));
    batches.forEach((b) => {
      if (b.category && b.category !== 'Not provided') {
        const low = b.category.toLowerCase();
        if (!seenLower.has(low)) {
          seenLower.add(low);
          list.push({ title: b.category, value: b.category });
        }
      }
    });
    return [{ title: 'All Categories', value: 'All' }, ...list];
  }, [batches]);

  const filteredBatches = batches.filter((b) => {
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !term ||
      (b.medicineName || '').toLowerCase().includes(term) ||
      (b.medicineId || '').toLowerCase().includes(term) ||
      (b.batchNumber || '').toLowerCase().includes(term) ||
      (b.supplierName || '').toLowerCase().includes(term);

    const matchesCategory =
      categoryFilter === 'All' ||
      b.category.toLowerCase() === categoryFilter.toLowerCase();

    const matchesSupplier =
      supplierFilter === 'All' ||
      b.supplierDocId === supplierFilter ||
      b.supplierDetails?._id === supplierFilter ||
      b.supplierId === supplierFilter ||
      b.supplierName === supplierFilter;

    let matchesStatus = true;
    if (statusFilter !== 'All') {
      if (statusFilter === 'Low Stock') {
        matchesStatus = Boolean(b.isLowStock) || b.status === 'Low Stock';
      } else if (statusFilter === 'Expiring Soon') {
        matchesStatus = Boolean(b.isExpiringSoon) || b.status === 'Expiring Soon';
      } else if (statusFilter === 'Expired') {
        matchesStatus = Boolean(b.isExpired) || b.status === 'Expired';
      } else if (statusFilter === 'Out of Stock') {
        matchesStatus = Boolean(b.isOutOfStock) || b.status === 'Out of Stock';
      } else if (statusFilter === 'Inactive') {
        matchesStatus = Boolean(b.isInactive) || b.status === 'Inactive';
      } else {
        matchesStatus = b.status.toLowerCase() === statusFilter.toLowerCase();
      }
    }

    return matchesSearch && matchesCategory && matchesSupplier && matchesStatus;
  });

  const totalPages = Math.ceil(filteredBatches.length / itemsPerPage) || 1;
  const paginatedBatches = filteredBatches.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const showSuccess = useCallback((msg: string) => {
    setSuccessMessage(msg);
    setErrorMessage(null);
    setTimeout(() => setSuccessMessage(null), 5000);
  }, []);

  const showError = useCallback((msg: string) => {
    setErrorMessage(msg);
    setSuccessMessage(null);
    setTimeout(() => setErrorMessage(null), 5000);
  }, []);

  const resolveBatchSupplierDocId = (batch: MedicineBatchItem): string => {
    if (batch.supplierDocId) return batch.supplierDocId;
    if (batch.supplier?._ref) return batch.supplier._ref;
    if (batch.supplierDetails?._id) return batch.supplierDetails._id;
    const match = supplierOptions.find(
      (s) => s._id === batch.supplierId || s.supplierId === batch.supplierId
    );
    return match?._id || '';
  };

  const handleOpenAdd = () => {
    setEditingBatch(null);
    setModalError(null);
    void fetchSuppliersForOptions();
    const firstActiveSupplier =
      supplierOptions.find((s) => s._id && s.status === 'active') ||
      supplierOptions.find((s) => Boolean(s._id));

    setFormData({
      medicineId: '',
      medicineName: '',
      category: MEDICINE_CATEGORY_OPTIONS[0].value,
      batchNumber: '',
      supplierRefId: firstActiveSupplier?._id || '',
      unit: MEDICINE_UNIT_OPTIONS[0].value,
      unitPriceLKR: '100',
      currentQuantity: '100',
      minStockThreshold: '25',
      expiryDate: '2027-12-31',
    });
    setShowAddModal(true);
  };

  const handleOpenEdit = (batch: MedicineBatchItem) => {
    setEditingBatch(batch);
    setModalError(null);
    void fetchSuppliersForOptions();
    const existingSupplierDocId = resolveBatchSupplierDocId(batch);
    const fallbackSupplier =
      supplierOptions.find((s) => s._id && s.status === 'active') ||
      supplierOptions.find((s) => Boolean(s._id));

    setFormData({
      medicineId: batch.medicineId,
      medicineName: batch.medicineName === 'Unnamed Medicine' ? '' : batch.medicineName,
      category: normalizeMedicineCategoryOption(batch.category),
      batchNumber: batch.batchNumber === 'Not provided' ? '' : batch.batchNumber,
      supplierRefId: existingSupplierDocId || fallbackSupplier?._id || '',
      unit: normalizeMedicineUnitOption(batch.unit),
      unitPriceLKR:
        typeof batch.unitPriceLKR === 'number' ? String(batch.unitPriceLKR) : '',
      currentQuantity:
        typeof batch.currentQuantity === 'number'
          ? String(batch.currentQuantity)
          : '0',
      minStockThreshold:
        typeof batch.minStockThreshold === 'number'
          ? String(batch.minStockThreshold)
          : '0',
      expiryDate: batch.expiryDate !== 'Not provided' ? batch.expiryDate : '',
    });
    setShowAddModal(true);
  };

  const validateModalForm = ():
    | {
        ok: true;
        payload: Record<string, unknown>;
      }
    | { ok: false; error: string } => {
    const medId = formData.medicineId.trim();
    if (!medId || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(medId)) {
      return {
        ok: false,
        error:
          'Medicine ID must be 2–32 characters and start with a letter or number (letters, numbers, hyphens, or underscores only).',
      };
    }

    const batchNo = formData.batchNumber.trim();
    if (
      !batchNo ||
      batchNo.length < 2 ||
      batchNo.length > 48 ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$/.test(batchNo)
    ) {
      return {
        ok: false,
        error:
          'Batch Number must be 2–48 characters and start with a letter or number (letters, numbers, dots, hyphens, or underscores only).',
      };
    }

    const medName = formData.medicineName.trim();
    if (medName.length < 2 || medName.length > 120) {
      return {
        ok: false,
        error: 'Medicine Name must be between 2 and 120 characters.',
      };
    }

    const cat = formData.category.trim();
    if (!MEDICINE_CATEGORY_VALUES.includes(cat as MedicineCategoryValue)) {
      return {
        ok: false,
        error: `Please select a valid Category (${MEDICINE_CATEGORY_OPTIONS.map((o) => o.title).join(', ')}).`,
      };
    }

    const supRef = formData.supplierRefId.trim();
    if (!supRef) {
      return {
        ok: false,
        error: 'Please select a valid Supplier from Sanity CMS.',
      };
    }

    const unit = formData.unit.trim();
    if (!MEDICINE_UNIT_VALUES.includes(unit as MedicineUnitValue)) {
      return {
        ok: false,
        error: `Please select a valid Unit Type (${MEDICINE_UNIT_OPTIONS.map((o) => o.title).join(', ')}).`,
      };
    }

    const unitPriceRaw = formData.unitPriceLKR.trim();
    const unitPrice = Number(unitPriceRaw);
    if (!unitPriceRaw || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return {
        ok: false,
        error: 'Unit Price (LKR) must be a valid number greater than 0.',
      };
    }

    const minThreshRaw = formData.minStockThreshold.trim();
    const minThresh = Number(minThreshRaw);
    if (
      !minThreshRaw ||
      !Number.isFinite(minThresh) ||
      !Number.isInteger(minThresh) ||
      minThresh < 0
    ) {
      return {
        ok: false,
        error: 'Minimum Stock Level must be a whole integer of 0 or greater.',
      };
    }

    const expiry = formData.expiryDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
      return {
        ok: false,
        error: 'Expiry Date must use YYYY-MM-DD format.',
      };
    }
    const [y, m, d] = expiry.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      y < 2000 ||
      y > 2100 ||
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() + 1 !== m ||
      dt.getUTCDate() !== d
    ) {
      return {
        ok: false,
        error: 'Expiry Date is not a valid calendar date.',
      };
    }

    const payload: Record<string, unknown> = {
      medicineId: medId,
      medicineName: medName,
      category: cat,
      batchNumber: batchNo,
      supplierRefId: supRef,
      unit,
      unitPrice: Math.round(unitPrice * 100) / 100,
      minimumStockThreshold: minThresh,
      expiryDate: expiry,
    };

    if (!editingBatch) {
      const qtyRaw = formData.currentQuantity.trim();
      const qty = Number(qtyRaw);
      if (!qtyRaw || !Number.isFinite(qty) || !Number.isInteger(qty) || qty < 0) {
        return {
          ok: false,
          error: 'Stock Quantity must be a whole integer of 0 or greater.',
        };
      }
      payload.currentQuantity = qty;
    }

    return { ok: true, payload };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const validation = validateModalForm();
    if (!validation.ok) {
      setModalError(validation.error);
      return;
    }

    const payload = { ...validation.payload };

    if (editingBatch) {
      if (!editingBatch._id) {
        setModalError(
          'Missing Sanity document identifier (_id) for this batch. Please refresh.'
        );
        return;
      }
      if (editingBatch._rev) {
        payload._rev = editingBatch._rev;
      }
    }

    setSubmitting(true);
    try {
      const url = editingBatch
        ? `/api/sanity/medicines/${encodeURIComponent(editingBatch._id!)}`
        : '/api/sanity/medicines';
      const method = editingBatch ? 'PATCH' : 'POST';

      const res = await authenticatedFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg =
          data?.error || `HTTP ${res.status}: Failed to save medicine batch.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'DUPLICATE_MEDICINE_BATCH' &&
          errCode !== 'INVALID_SUPPLIER_REFERENCE' &&
          errCode !== 'INACTIVE_SUPPLIER' &&
          errCode !== 'CONCURRENT_MODIFICATION' &&
          errCode !== 'NOT_FOUND' &&
          errCode !== 'INVALID_REQUEST';

        if (isFirebaseAuthError) {
          setShowAddModal(false);
          onAuthExpiredRef.current?.(errMsg);
          return;
        }

        setModalError(errMsg);
        return;
      }

      const editedDocId = editingBatch?._id;
      setShowAddModal(false);
      setEditingBatch(null);
      const updatedList = await fetchMedicinesFromRoute();
      if (editedDocId && viewingBatch?._id === editedDocId && updatedList) {
        const refreshedItem = updatedList.find((item) => item._id === editedDocId);
        if (refreshedItem) {
          setViewingBatch(refreshedItem);
        }
      }
      showSuccess(
        editedDocId
          ? 'Medicine batch updated in Sanity CMS.'
          : 'Medicine batch added to Sanity CMS.'
      );
    } catch (err: any) {
      setModalError(err?.message || 'Unable to save medicine batch to Sanity CMS.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingBatch) return;
    if (!deactivatingBatch._id) {
      showError(
        'Missing Sanity document identifier (_id). Please refresh and try again.'
      );
      setDeactivatingBatch(null);
      return;
    }

    setDeactivating(true);
    try {
      const res = await authenticatedFetch(
        `/api/sanity/medicines/${encodeURIComponent(deactivatingBatch._id)}/deactivate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            deactivatingBatch._rev ? { _rev: deactivatingBatch._rev } : {}
          ),
        }
      );

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg =
          data?.error || `HTTP ${res.status}: Failed to deactivate medicine batch.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'CONCURRENT_MODIFICATION' &&
          errCode !== 'NOT_FOUND' &&
          errCode !== 'INVALID_REQUEST';

        setDeactivatingBatch(null);
        if (isFirebaseAuthError) {
          onAuthExpiredRef.current?.(errMsg);
          return;
        }
        showError(errMsg);
        return;
      }

      const targetDocId = deactivatingBatch._id;
      setDeactivatingBatch(null);
      const updatedList = await fetchMedicinesFromRoute();
      if (viewingBatch?._id === targetDocId && updatedList) {
        const refreshedItem = updatedList.find((item) => item._id === targetDocId);
        if (refreshedItem) {
          setViewingBatch(refreshedItem);
        }
      }
      showSuccess('Medicine batch deactivated successfully.');
    } catch (err: any) {
      setDeactivatingBatch(null);
      showError(
        err?.message || 'Unable to deactivate medicine batch in Sanity CMS.'
      );
    } finally {
      setDeactivating(false);
    }
  };

  // Show active suppliers first, plus any currently linked inactive supplier when editing
  const selectableSuppliers = supplierOptions.filter((s) => {
    if (!s._id) return false;
    if (s.status === 'active') return true;
    return Boolean(editingBatch && formData.supplierRefId === s._id);
  });

  const activeBatches = batches.filter(
    (b) => !b.isInactive && b.status !== 'Inactive'
  );
  const expiredBatches = activeBatches.filter(
    (b) => Boolean(b.isExpired) || b.status === 'Expired'
  );
  const outOfStockBatches = activeBatches.filter(
    (b) => Boolean(b.isOutOfStock) || b.status === 'Out of Stock'
  );
  const lowStockBatches = activeBatches.filter(
    (b) => Boolean(b.isLowStock) || b.status === 'Low Stock'
  );
  const expiringSoonBatches = activeBatches.filter(
    (b) => Boolean(b.isExpiringSoon) || b.status === 'Expiring Soon'
  );
  const availableBatches = activeBatches.filter((b) =>
    Boolean(b.isAvailableForDispensing)
  );

  const todayColombo = getColomboTodayDateString();
  const isFormExpiryInPast =
    /^\d{4}-\d{2}-\d{2}$/.test(formData.expiryDate.trim()) &&
    formData.expiryDate.trim() < todayColombo;

  return (
    <div className="space-y-6 max-w-full min-w-0">
      {/* Header Actions & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs min-w-0 max-w-full">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Medicine & Inventory Management
            </h2>
            {!loading && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                {batches.length} {batches.length === 1 ? 'Batch' : 'Batches'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Track batch numbers, expiry dates, LKR unit pricing, and stock thresholds in Sanity CMS.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-2 w-full sm:w-auto shrink-0 min-w-0">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="Refresh Inventory"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleOpenAdd}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-1.5 text-center min-w-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Add Batch</span>
          </button>
        </div>
      </div>

      {/* Upstream Status / Error Banner */}
      {error && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl text-xs space-y-2.5 min-w-0">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Upstream Sanity Status {errorStatusCode ? `(HTTP ${errorStatusCode})` : ''}
            </span>
          </div>
          <p className="font-mono bg-white/80 p-2.5 rounded-xl border border-amber-100 text-[11px] text-amber-950 break-words">
            {error}
          </p>
        </div>
      )}

      {/* Success / Error Banners */}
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

      {/* Expired Stock Warning Banner if any */}
      {expiredBatches.length > 0 && (
        <div className="bg-rose-950 text-white p-4 rounded-2xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6 text-white" />
            </div>
            <div>
              <h4 className="font-bold text-sm">
                Expired Stock Quarantined ({expiredBatches.length}{' '}
                {expiredBatches.length === 1 ? 'batch' : 'batches'})
              </h4>
              <p className="text-xs text-rose-200">
                Expired batches are excluded from usable inventory and blocked from dispensing.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setStatusFilter('Expired');
              setCurrentPage(1);
            }}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-xl transition-colors shrink-0 self-start sm:self-auto"
          >
            Review Quarantined
          </button>
        </div>
      )}

      {/* Live Stock & Expiry Alert Strip */}
      {!loading && batches.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('All');
              setCurrentPage(1);
            }}
            className={`text-left p-3.5 rounded-2xl border transition-all ${
              statusFilter === 'All'
                ? 'bg-emerald-50/70 border-emerald-300 shadow-xs'
                : 'bg-white border-slate-200 hover:border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700">
              <span>Dispensable</span>
              <ShieldCheck className="w-3.5 h-3.5" />
            </div>
            <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
              {availableBatches.length}
            </p>
            <p className="text-[10px] text-slate-500">Active, non-expired stock</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('Low Stock');
              setCurrentPage(1);
            }}
            className={`text-left p-3.5 rounded-2xl border transition-all ${
              statusFilter === 'Low Stock'
                ? 'bg-amber-50 border-amber-300 shadow-xs'
                : 'bg-white border-slate-200 hover:border-amber-200'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-700">
              <span>Low Stock</span>
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
              {lowStockBatches.length}
            </p>
            <p className="text-[10px] text-slate-500">Qty ≤ min threshold</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('Out of Stock');
              setCurrentPage(1);
            }}
            className={`text-left p-3.5 rounded-2xl border transition-all ${
              statusFilter === 'Out of Stock'
                ? 'bg-rose-50 border-rose-300 shadow-xs'
                : 'bg-white border-slate-200 hover:border-rose-200'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-rose-700">
              <span>Out of Stock</span>
              <PackageX className="w-3.5 h-3.5" />
            </div>
            <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
              {outOfStockBatches.length}
            </p>
            <p className="text-[10px] text-slate-500">0 units remaining</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('Expiring Soon');
              setCurrentPage(1);
            }}
            className={`text-left p-3.5 rounded-2xl border transition-all ${
              statusFilter === 'Expiring Soon'
                ? 'bg-orange-50 border-orange-300 shadow-xs'
                : 'bg-white border-slate-200 hover:border-orange-200'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-orange-700">
              <span>Expiring Soon</span>
              <Clock className="w-3.5 h-3.5" />
            </div>
            <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
              {expiringSoonBatches.length}
            </p>
            <p className="text-[10px] text-slate-500">
              Within {EXPIRING_SOON_THRESHOLD_DAYS} days
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('Expired');
              setCurrentPage(1);
            }}
            className={`text-left p-3.5 rounded-2xl border transition-all col-span-2 sm:col-span-1 ${
              statusFilter === 'Expired'
                ? 'bg-rose-100 border-rose-400 shadow-xs'
                : 'bg-white border-slate-200 hover:border-rose-300'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-rose-800">
              <span>Expired</span>
              <ShieldAlert className="w-3.5 h-3.5" />
            </div>
            <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
              {expiredBatches.length}
            </p>
            <p className="text-[10px] text-slate-500">Quarantined · Do not dispense</p>
          </button>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 pointer-events-none">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search name, ID, batch, supplier..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          />
        </div>

        <div>
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          >
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            value={supplierFilter}
            onChange={(e) => {
              setSupplierFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          >
            <option value="All">All Suppliers</option>
            {supplierOptions.map((s) => (
              <option
                key={s._id || s.supplierId}
                value={s._id || s.supplierId || s.companyName}
              >
                {s.companyName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          >
            <option value="All">All Stock Statuses</option>
            <option value="Normal">Normal</option>
            <option value="Low Stock">Low Stock</option>
            <option value="Expiring Soon">
              Expiring Soon (≤ {EXPIRING_SOON_THRESHOLD_DAYS}d)
            </option>
            <option value="Expired">Expired (Quarantined)</option>
            <option value="Out of Stock">Out of Stock</option>
            <option value="Inactive">Inactive</option>
          </select>
        </div>
      </div>

      {/* Content State: Loading, Empty, or Data */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center space-y-3 shadow-xs">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-700">
            Fetching medicine batches from Sanity CMS...
          </p>
        </div>
      ) : filteredBatches.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Pill className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">
            No Sanity Medicine Batches Displayed
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {error
              ? 'Upstream Sanity request returned an error. Mock records are removed to preserve data authenticity.'
              : 'No medicine batch records matching your filter were returned from Sanity CMS.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Medicine & ID</th>
                  <th className="py-3.5 px-4">Batch & Supplier</th>
                  <th className="py-3.5 px-4">Category & Unit</th>
                  <th className="py-3.5 px-4">Unit Price (LKR)</th>
                  <th className="py-3.5 px-4">Quantity / Threshold</th>
                  <th className="py-3.5 px-4">Expiry Date</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {paginatedBatches.map((b) => {
                  const isInactive = Boolean(b.isInactive) || b.status === 'Inactive';
                  const isExpired = Boolean(b.isExpired) || b.status === 'Expired';
                  return (
                    <tr
                      key={b.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isExpired
                          ? 'bg-rose-50/40'
                          : isInactive
                            ? 'bg-slate-50/70 opacity-80'
                            : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isExpired
                                ? 'bg-rose-100 text-rose-700'
                                : isInactive
                                  ? 'bg-slate-200 text-slate-500'
                                  : 'bg-emerald-50 text-emerald-600'
                            }`}
                          >
                            <Pill className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-900">
                              {b.medicineName}
                            </span>
                            <p className="text-[10px] text-slate-400 font-mono font-normal">
                              ID: {b.medicineId}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div>
                          <span className="font-mono font-bold text-slate-950">
                            {b.batchNumber}
                          </span>
                          <p
                            className="text-[10px] text-slate-500 truncate max-w-[150px]"
                            title={b.supplierName}
                          >
                            {b.supplierName}
                          </p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-[11px]">
                            {getMedicineCategoryLabel(b.category)}
                          </span>
                          <p className="text-[10px] text-slate-400">
                            {getMedicineUnitLabel(b.unit)}
                          </p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums">
                        {typeof b.unitPriceLKR === 'number'
                          ? `Rs. ${b.unitPriceLKR.toFixed(2)}`
                          : b.unitPriceLKR}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums">
                        <div>
                          <span>
                            {typeof b.currentQuantity === 'number'
                              ? Number(b.currentQuantity)
                              : b.currentQuantity}{' '}
                            {getMedicineUnitLabel(b.unit)}
                          </span>
                          <p className="text-[10px] text-slate-400 font-normal">
                            Min: {b.minStockThreshold}
                          </p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <div>
                            <span>{b.expiryDate}</span>
                            {typeof b.daysUntilExpiry === 'number' && !isInactive && (
                              <p
                                className={`text-[10px] ${
                                  b.daysUntilExpiry < 0
                                    ? 'text-rose-700 font-semibold'
                                    : b.daysUntilExpiry <= EXPIRING_SOON_THRESHOLD_DAYS
                                      ? 'text-orange-700 font-semibold'
                                      : 'text-slate-400'
                                }`}
                              >
                                {b.daysUntilExpiry < 0
                                  ? `Expired ${Math.abs(b.daysUntilExpiry)}d ago`
                                  : b.daysUntilExpiry === 0
                                    ? 'Expires today'
                                    : `${b.daysUntilExpiry}d left`}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                b.status === 'Normal' || b.status === 'In stock'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : b.status === 'Low Stock'
                                    ? 'bg-amber-50 text-amber-700'
                                    : b.status === 'Expiring Soon'
                                      ? 'bg-orange-50 text-orange-700'
                                      : b.status === 'Inactive'
                                        ? 'bg-slate-200 text-slate-700'
                                        : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {b.status}
                            </span>
                            {b.isExpiringSoon && b.isLowStock && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700">
                                Low Stock
                              </span>
                            )}
                          </div>
                          {isExpired ? (
                            <span className="text-[10px] font-semibold text-rose-700">
                              Do not dispense
                            </span>
                          ) : isInactive ? (
                            <span className="text-[10px] font-semibold text-slate-500">
                              Deactivated
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setViewingBatch(b)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(b)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="Edit Batch"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setDeactivatingBatch(b)}
                            disabled={isInactive}
                            className="p-1.5 rounded-lg hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed text-amber-700 transition-colors"
                            title={
                              isInactive
                                ? 'Batch is already inactive'
                                : 'Deactivate Batch'
                            }
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between p-4 sm:px-6 sm:py-3.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 gap-3 text-center sm:text-left">
            <div>
              Showing{' '}
              <span className="font-semibold">
                {filteredBatches.length === 0
                  ? 0
                  : (currentPage - 1) * itemsPerPage + 1}
              </span>{' '}
              to{' '}
              <span className="font-semibold">
                {Math.min(currentPage * itemsPerPage, filteredBatches.length)}
              </span>{' '}
              of <span className="font-semibold">{filteredBatches.length}</span> batch
              records (Sanity CMS)
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium disabled:opacity-40 hover:bg-slate-100 transition-colors flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" /> Prev
              </button>
              <span className="font-medium px-2">
                Page {currentPage} of {totalPages}
              </span>
              <button
                onClick={() =>
                  setCurrentPage((prev) => Math.min(prev + 1, totalPages))
                }
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium disabled:opacity-40 hover:bg-slate-100 transition-colors flex items-center gap-1"
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      {viewingBatch && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-lg">
                  <Pill className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {viewingBatch.medicineName}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    Medicine ID: {viewingBatch.medicineId} · Batch:{' '}
                    {viewingBatch.batchNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setViewingBatch(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Category
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {getMedicineCategoryLabel(viewingBatch.category)}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Supplier
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingBatch.supplierName}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Unit Type
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {getMedicineUnitLabel(viewingBatch.unit)}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Unit Price (LKR)
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                  {typeof viewingBatch.unitPriceLKR === 'number'
                    ? `Rs. ${viewingBatch.unitPriceLKR.toFixed(2)}`
                    : viewingBatch.unitPriceLKR}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Current Quantity
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                  {typeof viewingBatch.currentQuantity === 'number'
                    ? Number(viewingBatch.currentQuantity)
                    : viewingBatch.currentQuantity}{' '}
                  {getMedicineUnitLabel(viewingBatch.unit)}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Min Stock Threshold
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                  {viewingBatch.minStockThreshold}{' '}
                  {getMedicineUnitLabel(viewingBatch.unit)}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Expiry Date
                </span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingBatch.expiryDate}
                </p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Stock Status
                </span>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      viewingBatch.status === 'Normal' ||
                      viewingBatch.status === 'In stock'
                        ? 'bg-emerald-50 text-emerald-700'
                        : viewingBatch.status === 'Low Stock'
                          ? 'bg-amber-50 text-amber-700'
                          : viewingBatch.status === 'Expiring Soon'
                            ? 'bg-orange-50 text-orange-700'
                            : viewingBatch.status === 'Inactive'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {viewingBatch.status}
                  </span>
                  {viewingBatch.isExpiringSoon && viewingBatch.isLowStock && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700">
                      Low Stock
                    </span>
                  )}
                </div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Dispensing Eligibility
                </span>
                <p
                  className={`text-xs font-bold mt-0.5 ${
                    viewingBatch.isAvailableForDispensing
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {viewingBatch.isAvailableForDispensing
                    ? 'Available for Dispensing'
                    : viewingBatch.isExpired
                      ? 'Quarantined — Expired Stock (Do Not Dispense)'
                      : viewingBatch.isInactive
                        ? 'Inactive — Deactivated Batch (Do Not Dispense)'
                        : 'Unavailable — Out of Stock'}
                </p>
              </div>
              {viewingBatch.rawStatus && (
                <div className="sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Sanity Record Status
                  </span>
                  <p className="text-xs text-slate-700 mt-0.5">
                    {viewingBatch.rawStatus}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end pt-4 border-t border-slate-100">
              <button
                onClick={() => setViewingBatch(null)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Batch Modal (Persistent Sanity CMS) */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingBatch ? 'Edit Medicine Batch' : 'Add New Medicine Batch'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Changes are saved directly to Sanity CMS (
                  {editingBatch
                    ? `${editingBatch.medicineId} · ${editingBatch.batchNumber}`
                    : 'New Batch'}
                  ).
                </p>
              </div>
              <button
                onClick={() => !submitting && setShowAddModal(false)}
                disabled={submitting}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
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

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Medicine ID *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={formData.medicineId}
                    onChange={(e) =>
                      setFormData({ ...formData, medicineId: e.target.value })
                    }
                    placeholder="e.g. MED-101"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Batch Number *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={48}
                    value={formData.batchNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, batchNumber: e.target.value })
                    }
                    placeholder="e.g. APX-2026-X1"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Medicine Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formData.medicineName}
                  onChange={(e) =>
                    setFormData({ ...formData, medicineName: e.target.value })
                  }
                  placeholder="e.g. Paracetamol Extra 500mg"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category *
                  </label>
                  <select
                    required
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({ ...formData, category: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="">Select category...</option>
                    {MEDICINE_CATEGORY_OPTIONS.map((categoryOption) => (
                      <option key={categoryOption.value} value={categoryOption.value}>
                        {categoryOption.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier *
                  </label>
                  <select
                    required
                    disabled={loadingSuppliers && selectableSuppliers.length === 0}
                    value={formData.supplierRefId}
                    onChange={(e) =>
                      setFormData({ ...formData, supplierRefId: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="">
                      {loadingSuppliers ? 'Loading suppliers...' : 'Select a supplier...'}
                    </option>
                    {selectableSuppliers.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.supplierId} · {s.companyName}
                        {s.status === 'inactive' ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Type *
                  </label>
                  <select
                    required
                    value={formData.unit}
                    onChange={(e) =>
                      setFormData({ ...formData, unit: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="">Select unit...</option>
                    {MEDICINE_UNIT_OPTIONS.map((unitOption) => (
                      <option key={unitOption.value} value={unitOption.value}>
                        {unitOption.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Price (LKR) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={formData.unitPriceLKR}
                    onChange={(e) =>
                      setFormData({ ...formData, unitPriceLKR: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Expiry Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.expiryDate}
                    onChange={(e) =>
                      setFormData({ ...formData, expiryDate: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {isFormExpiryInPast && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-xl text-[11px] flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    Selected expiry date is in the past. This batch will be quarantined as{' '}
                    <strong>Expired</strong> and blocked from dispensing.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stock Quantity {editingBatch ? '(Locked)' : '* (Min: 0)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required={!editingBatch}
                    disabled={Boolean(editingBatch)}
                    value={formData.currentQuantity}
                    onChange={(e) =>
                      setFormData({ ...formData, currentQuantity: e.target.value })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                  {editingBatch && (
                    <p className="text-[10px] text-slate-500 mt-1">
                      Quantity changes must go through Stock IN / Stock OUT transactions.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Minimum Stock Level *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={formData.minStockThreshold}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        minStockThreshold: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 tabular-nums"
                  />
                </div>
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
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-1.5"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {submitting
                      ? 'Saving...'
                      : editingBatch
                        ? 'Save Changes'
                        : 'Save Medicine Batch'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Batch Confirmation Modal */}
      {deactivatingBatch && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Deactivate Medicine Batch
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {deactivatingBatch.medicineId} · {deactivatingBatch.batchNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => !deactivating && setDeactivatingBatch(null)}
                disabled={deactivating}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Are you sure you want to mark &ldquo;{deactivatingBatch.medicineName}&rdquo; (Batch:{' '}
                {deactivatingBatch.batchNumber}) as inactive?
              </p>
              <p className="text-amber-900 leading-relaxed">
                The batch document and historical stock movements will remain preserved in Sanity CMS, and this stock will be excluded from dispensing.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deactivating}
                onClick={() => setDeactivatingBatch(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deactivating}
                onClick={handleConfirmDeactivate}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-1.5"
              >
                {deactivating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deactivating ? 'Deactivating...' : 'Deactivate Batch'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
