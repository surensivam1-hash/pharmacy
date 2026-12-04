import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Building2, 
  Search, 
  Plus, 
  Phone, 
  Mail, 
  MapPin, 
  Edit3, 
  Ban, 
  X, 
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Eye,
  ChevronLeft,
  ChevronRight,
  Package,
  Users,
  Loader2,
  RefreshCw
} from 'lucide-react';
import { Supplier, InventoryBatch, Employee } from '../../types/pharmacy';
import { PharmacyService } from '../../services/pharmacyService';
import { authenticatedFetch } from '../../lib/firebaseClient';

interface SupplierManagementProps {
  suppliers: Supplier[];
  onUpdate: () => void;
  onAuthExpired?: (msg?: string) => void;
}

export const SupplierManagementModule: React.FC<SupplierManagementProps> = ({
  onUpdate,
  onAuthExpired,
}) => {
  // Initialize with empty array: no mock supplier fallbacks
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = useState<number | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const [showAddModal, setShowAddModal] = useState(false);
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [deactivatingSupplier, setDeactivatingSupplier] = useState<Supplier | null>(null);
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
    supplierId: '',
    companyName: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    status: 'active' as 'active' | 'inactive'
  });

  // Server-side Route Handler fetch from same-origin /api/sanity/suppliers
  const fetchSuppliersFromRoute = useCallback(async (): Promise<boolean> => {
    try {
      const res = await authenticatedFetch('/api/sanity/suppliers');
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const errCode = typeof errData?.code === 'string' ? errData.code : '';
        const sanitizedMsg = errData?.error || `HTTP ${res.status}: Failed to fetch suppliers`;
        const isSanityError =
          errCode === 'SANITY_CONFIG_MISSING' ||
          errCode === 'SANITY_WRITE_CONFIG_MISSING' ||
          errCode === 'SANITY_UPSTREAM_ERROR' ||
          errCode === 'SANITY_CONFLICT';

        if (
          !isSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          setSuppliers([]);
          setLoading(false);
          onAuthExpiredRef.current?.(sanitizedMsg);
          return false;
        }
        setErrorStatusCode(res.status);
        setError(sanitizedMsg);
        setSuppliers([]); // Strictly no mock fallback
        setLoading(false);
        return false;
      }

      const supplierArray = await res.json();
      const records: any[] = Array.isArray(supplierArray) ? supplierArray : [];

      const cleanField = (val: any) => {
        if (val === null || val === undefined) return 'Not provided';
        const s = String(val).trim();
        return s.length > 0 ? s : 'Not provided';
      };

      const mappedSuppliers: Supplier[] = records.map((item: any, index: number) => ({
        supplierId: item.supplierId && String(item.supplierId).trim() ? String(item.supplierId).trim() : (item._id || `SUP00${index + 1}`),
        companyName: item.companyName && String(item.companyName).trim() ? String(item.companyName).trim() : 'Unnamed Supplier',
        contactPerson: cleanField(item.contactPerson),
        phone: cleanField(item.phone),
        email: cleanField(item.email),
        address: cleanField(item.address),
        status: item.status && String(item.status).toLowerCase() === 'inactive' ? 'inactive' : 'active',
        _id: item._id,
        _rev: item._rev
      }));

      setSuppliers(mappedSuppliers);
      PharmacyService.saveSuppliers(mappedSuppliers);
      onUpdateRef.current(); // Updates Total Suppliers on dashboard
      setLoading(false);
      setError(null);
      setErrorStatusCode(null);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Server route request failed');
      setSuppliers([]); // Strictly no mock fallback
      setLoading(false);
      return false;
    }
  }, []);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setErrorStatusCode(null);
    void fetchSuppliersFromRoute();
  };

  // Run server fetch on component mount
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchSuppliersFromRoute();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchSuppliersFromRoute]);

  const filteredSuppliers = suppliers.filter(s => {
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch = 
      !term ||
      (s.companyName || '').toLowerCase().includes(term) || 
      (s.contactPerson || '').toLowerCase().includes(term) ||
      (s.email || '').toLowerCase().includes(term) ||
      (s.phone || '').toLowerCase().includes(term) ||
      (s.address || '').toLowerCase().includes(term) ||
      (s.supplierId || '').toLowerCase().includes(term);

    const matchesStatus = statusFilter === 'All' || 
                          (s.status || '').toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.ceil(filteredSuppliers.length / itemsPerPage) || 1;
  const paginatedSuppliers = filteredSuppliers.slice(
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

  const editableValue = (val?: string) => {
    if (!val || val === 'Not provided') return '';
    return val;
  };

  const handleOpenAdd = () => {
    setEditingSupplier(null);
    setModalError(null);
    setFormData({
      supplierId: '',
      companyName: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      status: 'active'
    });
    setShowAddModal(true);
  };

  const handleOpenEdit = (sup: Supplier) => {
    setEditingSupplier(sup);
    setModalError(null);
    setFormData({
      supplierId: sup.supplierId,
      companyName: sup.companyName === 'Unnamed Supplier' ? '' : sup.companyName,
      contactPerson: editableValue(sup.contactPerson),
      phone: editableValue(sup.phone),
      email: editableValue(sup.email),
      address: editableValue(sup.address),
      status: sup.status
    });
    setShowAddModal(true);
  };

  const validateForm = (): boolean => {
    const trimmedId = formData.supplierId.trim();
    if (!trimmedId) {
      setModalError('Supplier ID is required.');
      return false;
    }
    if (trimmedId.length < 2 || trimmedId.length > 32 || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(trimmedId)) {
      setModalError('Supplier ID must be 2–32 characters and start with a letter or number (letters, numbers, hyphens, or underscores only).');
      return false;
    }
    const trimmedName = formData.companyName.trim();
    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 120) {
      setModalError('Company Name must be between 2 and 120 characters.');
      return false;
    }
    const trimmedEmail = formData.email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setModalError('Please enter a valid email address.');
      return false;
    }
    const trimmedPhone = formData.phone.trim();
    if (trimmedPhone) {
      const digits = trimmedPhone.replace(/\D/g, '');
      if (!/^\+?[0-9\s\-()]{7,20}$/.test(trimmedPhone) || digits.length < 7 || digits.length > 15) {
        setModalError('Please enter a valid pharmacy phone number (7–15 digits).');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!validateForm()) return;

    const payload: Record<string, unknown> = {
      supplierId: formData.supplierId.trim(),
      companyName: formData.companyName.trim(),
      contactPerson: formData.contactPerson.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      address: formData.address.trim(),
      status: formData.status,
    };

    if (editingSupplier) {
      if (!editingSupplier._id) {
        setModalError('Missing Sanity document identifier (_id) for this supplier. Please refresh.');
        return;
      }
      if (editingSupplier._rev) {
        payload._rev = editingSupplier._rev;
      }
    }

    setSubmitting(true);
    try {
      const url = editingSupplier
        ? `/api/sanity/suppliers/${encodeURIComponent(editingSupplier._id!)}`
        : '/api/sanity/suppliers';
      const method = editingSupplier ? 'PATCH' : 'POST';

      const res = await authenticatedFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg = data?.error || `HTTP ${res.status}: Failed to save supplier.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'DUPLICATE_SUPPLIER_ID' &&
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

      setShowAddModal(false);
      setEditingSupplier(null);
      await fetchSuppliersFromRoute();
      showSuccess('Supplier saved successfully.');
    } catch (err: any) {
      setModalError(err?.message || 'Unable to save supplier to Sanity CMS.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingSupplier) return;
    if (!deactivatingSupplier._id) {
      showError('Missing Sanity document identifier (_id). Please refresh and try again.');
      setDeactivatingSupplier(null);
      return;
    }

    setDeactivating(true);
    try {
      const res = await authenticatedFetch(
        `/api/sanity/suppliers/${encodeURIComponent(deactivatingSupplier._id)}/deactivate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            deactivatingSupplier._rev ? { _rev: deactivatingSupplier._rev } : {}
          ),
        }
      );

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg = data?.error || `HTTP ${res.status}: Failed to deactivate supplier.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'CONCURRENT_MODIFICATION' &&
          errCode !== 'NOT_FOUND' &&
          errCode !== 'INVALID_REQUEST';

        setDeactivatingSupplier(null);
        if (isFirebaseAuthError) {
          onAuthExpiredRef.current?.(errMsg);
          return;
        }
        showError(errMsg);
        return;
      }

      setDeactivatingSupplier(null);
      await fetchSuppliersFromRoute();
      showSuccess('Supplier deactivated successfully.');
    } catch (err: any) {
      setDeactivatingSupplier(null);
      showError(err?.message || 'Unable to deactivate supplier in Sanity CMS.');
    } finally {
      setDeactivating(false);
    }
  };

  const getSupplierMedicines = (supplierId: string, companyName: string): InventoryBatch[] => {
    const batches = PharmacyService.getInventoryBatches();
    return batches.filter(b => b.supplierId === supplierId || b.supplierName === companyName);
  };

  const getSupplierEmployees = (supplierId: string): Employee[] => {
    const employees = PharmacyService.getEmployees();
    return employees.filter(e => e.supplierId === supplierId);
  };

  return (
    <div className="space-y-6 max-w-full min-w-0">
      {/* Header Actions & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs min-w-0 max-w-full">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Supplier Management</h2>
            {!loading && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                {suppliers.length} {suppliers.length === 1 ? 'Supplier' : 'Suppliers'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Manage pharmaceutical vendors, supplier accounts, and distribution records.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-2 w-full sm:w-auto shrink-0 min-w-0">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="Refresh Suppliers"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleOpenAdd}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-1.5 text-center min-w-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Add Supplier</span>
          </button>
        </div>
      </div>

      {/* Upstream Status / Error Banner (Shown only on error) */}
      {error && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl text-xs space-y-2.5 min-w-0">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Upstream Sanity Status {errorStatusCode ? `(HTTP ${errorStatusCode})` : ''}</span>
          </div>
          <p className="font-mono bg-white/80 p-2.5 rounded-xl border border-amber-100 text-[11px] text-amber-950 break-words">
            {error}
          </p>
          <div className="text-[11px] text-slate-600 space-y-1 bg-white/50 p-2.5 rounded-xl border border-amber-100">
            <p>
              • <strong>Authenticated Sanity Access:</strong> Server-side queries require <code className="font-mono text-amber-800">SANITY_API_READ_TOKEN</code> for published reads on <code className="font-mono text-amber-800">nju72ut0 / production</code>.
            </p>
            <p>
              • <strong>Strict Data Integrity:</strong> No mock or synthetic supplier records are injected when upstream Sanity returns an error.
            </p>
          </div>
        </div>
      )}

      {/* Local Action Notice */}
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

      {/* Filter & Search Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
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
            placeholder="Search suppliers by ID, company name, contact..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          />
        </div>

        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2">
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">Status:</span>
          {['All', 'Active', 'Inactive'].map((status) => (
            <button
              key={status}
              onClick={() => {
                setStatusFilter(status);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Content State: Loading, Empty, or Data */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center space-y-3 shadow-xs">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-700">Fetching suppliers from /api/sanity/suppliers...</p>
        </div>
      ) : filteredSuppliers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No Sanity Suppliers Displayed</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {error 
              ? 'Upstream Sanity request returned an error. Mock records are removed to preserve data authenticity.'
              : 'No supplier records matching your filter were returned from Sanity CMS.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Mobile Card View */}
          <div className="grid grid-cols-1 sm:hidden gap-4">
            {paginatedSuppliers.map((s) => (
              <div key={s.supplierId} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-xs">{s.companyName}</h3>
                      <p className="text-[10px] text-slate-400 font-mono">{s.supplierId}</p>
                    </div>
                  </div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    s.status.toLowerCase() === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {s.status}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100 min-w-0">
                  <div className="flex items-center gap-1.5 font-medium text-slate-900 min-w-0">
                    <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">Contact: {s.contactPerson || 'Not provided'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="break-all font-mono text-[11px]">{s.phone || 'Not provided'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="break-all">{s.email || 'Not provided'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 flex-wrap">
                  <button
                    onClick={() => setViewingSupplier(s)}
                    className="flex-1 sm:flex-initial px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" /> View
                  </button>
                  <button
                    onClick={() => handleOpenEdit(s)}
                    className="flex-1 sm:flex-initial px-3 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    onClick={() => setDeactivatingSupplier(s)}
                    disabled={s.status.toLowerCase() === 'inactive'}
                    className="flex-1 sm:flex-initial px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 disabled:cursor-not-allowed text-amber-800 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <Ban className="w-3.5 h-3.5" /> {s.status.toLowerCase() === 'inactive' ? 'Inactive' : 'Deactivate'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden sm:block bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3.5 px-4">Supplier ID & Company</th>
                    <th className="py-3.5 px-4">Contact Person</th>
                    <th className="py-3.5 px-4">Phone & Email</th>
                    <th className="py-3.5 px-4">Business Address</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginatedSuppliers.map((s) => (
                    <tr key={s.supplierId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                            <Building2 className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-900">{s.companyName}</span>
                            <p className="text-[10px] text-slate-400 font-mono font-normal">{s.supplierId}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[150px]">{s.contactPerson || 'Not provided'}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-mono text-[11px]">{s.phone || 'Not provided'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="break-all max-w-[200px]">{s.email || 'Not provided'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 text-slate-600 max-w-xs">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate" title={s.address}>{s.address || 'Not provided'}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          s.status.toLowerCase() === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setViewingSupplier(s)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="View Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(s)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="Edit Supplier"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setDeactivatingSupplier(s)}
                            disabled={s.status.toLowerCase() === 'inactive'}
                            className="p-1.5 rounded-lg hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed text-amber-700 transition-colors"
                            title={s.status.toLowerCase() === 'inactive' ? 'Supplier is already inactive' : 'Deactivate Supplier'}
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between p-4 sm:px-6 sm:py-3.5 bg-white rounded-2xl border border-slate-200 text-xs text-slate-600 gap-3 text-center sm:text-left">
            <div>
              Showing <span className="font-semibold">{filteredSuppliers.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold">{Math.min(currentPage * itemsPerPage, filteredSuppliers.length)}</span> of <span className="font-semibold">{filteredSuppliers.length}</span> suppliers (Sanity CMS)
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium disabled:opacity-40 hover:bg-slate-100 transition-colors flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" /> Prev
              </button>
              <span className="font-medium px-2">Page {currentPage} of {totalPages}</span>
              <button
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-medium disabled:opacity-40 hover:bg-slate-100 transition-colors flex items-center gap-1"
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Supplier Details Modal */}
      {viewingSupplier && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center font-bold text-lg">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{viewingSupplier.companyName}</h3>
                  <p className="text-xs text-slate-500 font-mono">Supplier ID: {viewingSupplier.supplierId}</p>
                </div>
              </div>
              <button 
                onClick={() => setViewingSupplier(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Supplier Information Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Contact Person</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 break-words">{viewingSupplier.contactPerson || 'Not provided'}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Account Status</span>
                <div className="mt-0.5">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    (viewingSupplier.status || '').toLowerCase() === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {viewingSupplier.status || 'active'}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Email Address</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 break-all">{viewingSupplier.email || 'Not provided'}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Phone Number</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 break-words font-mono text-[11px]">{viewingSupplier.phone || 'Not provided'}</p>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Business Address</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 break-words">{viewingSupplier.address || 'Not provided'}</p>
              </div>
            </div>

            {/* Related Supplier Employees */}
            <div>
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2.5 flex items-center gap-2">
                <Users className="w-4 h-4 text-violet-600" /> Linked Supplier Employees ({getSupplierEmployees(viewingSupplier.supplierId).length})
              </h4>
              <div className="space-y-2">
                {getSupplierEmployees(viewingSupplier.supplierId).length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center bg-slate-50 rounded-xl">No supplier employees linked to this company.</p>
                ) : (
                  getSupplierEmployees(viewingSupplier.supplierId).map(emp => (
                    <div key={emp.id} className="p-3 rounded-xl bg-violet-50/50 border border-violet-100 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center font-bold text-xs">
                          {emp.name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">{emp.name}</p>
                          <p className="text-[10px] text-slate-500">{emp.role} · {emp.email}</p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        emp.status === 'Active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                      }`}>
                        {emp.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* List of Medicines Supplied by this Supplier */}
            <div>
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2.5 flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-600" /> Medicines & Batches Supplied
              </h4>
              <div className="space-y-2">
                {getSupplierMedicines(viewingSupplier.supplierId, viewingSupplier.companyName).length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center bg-slate-50 rounded-xl">No active inventory batches logged for this supplier.</p>
                ) : (
                  getSupplierMedicines(viewingSupplier.supplierId, viewingSupplier.companyName).map(b => (
                    <div key={b.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                          <Package className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">{b.medicineName}</p>
                          <p className="text-[10px] text-slate-500 font-mono">Batch: {b.batchNumber} · Loc: {b.storageLocation}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-bold text-slate-900 tabular-nums">{b.quantity} units</span>
                        <p className="text-[10px] text-emerald-600 font-medium">Exp: {b.expiryDate}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex items-center justify-end pt-4 border-t border-slate-100">
              <button
                onClick={() => setViewingSupplier(null)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Supplier Modal (Persistent Sanity CMS) */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingSupplier ? 'Edit Supplier Details' : 'Add New Supplier'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Changes are saved directly to Sanity CMS ({editingSupplier ? editingSupplier.supplierId : 'New Record'}).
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier ID *</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={formData.supplierId}
                    onChange={(e) => setFormData({ ...formData, supplierId: e.target.value })}
                    placeholder="e.g. SUP003"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Distributor Name *</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formData.companyName}
                  onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  placeholder="e.g. ABC Medical Suppliers"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Person</label>
                <input
                  type="text"
                  maxLength={100}
                  value={formData.contactPerson}
                  onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                  placeholder="e.g. Jonathan Vance"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    maxLength={150}
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="orders@distributor.com"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+94 11 234 5678"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Business Address</label>
                <input
                  type="text"
                  maxLength={300}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="104 Industrial Parkway, Colombo 03"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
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
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-1.5"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {submitting
                      ? 'Saving...'
                      : editingSupplier
                        ? 'Save Changes'
                        : 'Save Supplier'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Supplier Confirmation Modal */}
      {deactivatingSupplier && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Deactivate Supplier</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {deactivatingSupplier.supplierId} · {deactivatingSupplier.companyName}
                  </p>
                </div>
              </div>
              <button
                onClick={() => !deactivating && setDeactivatingSupplier(null)}
                disabled={deactivating}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Are you sure you want to mark this supplier as inactive?
              </p>
              <p className="text-amber-900 leading-relaxed">
                The supplier record will remain preserved in Sanity CMS so linked employees, medicine batches, and historical stock movements stay intact.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deactivating}
                onClick={() => setDeactivatingSupplier(null)}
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
                <span>{deactivating ? 'Deactivating...' : 'Deactivate Supplier'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
