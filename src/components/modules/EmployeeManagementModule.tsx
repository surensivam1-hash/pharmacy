import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Users, 
  Search, 
  Plus, 
  Phone, 
  Clock, 
  Edit3, 
  Ban, 
  X,
  Eye,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Loader2
} from 'lucide-react';
import { Employee, Supplier } from '../../types/pharmacy';
import { PharmacyService } from '../../services/pharmacyService';
import { authenticatedFetch } from '../../lib/firebaseClient';

interface EmployeeManagementProps {
  employees: Employee[];
  suppliers: Supplier[];
  onUpdate: () => void;
  onAuthExpired?: (msg?: string) => void;
}

export const EmployeeManagementModule: React.FC<EmployeeManagementProps> = ({
  suppliers: initialSuppliers,
  onUpdate,
  onAuthExpired,
}) => {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<Supplier[]>(initialSuppliers || []);
  const [loadingSuppliers, setLoadingSuppliers] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = useState<number | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [orgFilter, setOrgFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const [showAddModal, setShowAddModal] = useState(false);
  const [viewingEmployee, setViewingEmployee] = useState<Employee | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [deactivatingEmployee, setDeactivatingEmployee] = useState<Employee | null>(null);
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
    employeeId: '',
    fullName: '',
    email: '',
    phone: '',
    designation: 'Pharmacist',
    status: 'Active' as Employee['status'],
    joiningDate: new Date().toISOString().split('T')[0],
    organizationType: 'Pharmacy' as 'Pharmacy' | 'Supplier',
    relatedSupplierId: '',
  });

  const fetchSuppliersForOptions = useCallback(async () => {
    setLoadingSuppliers(true);
    try {
      const res = await authenticatedFetch('/api/sanity/suppliers');
      if (!res.ok) {
        return;
      }
      const supplierArray = await res.json();
      if (!Array.isArray(supplierArray)) return;

      const cleanField = (val: any) => {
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
      // Fall back to existing prop options silently if supplier fetch fails transiently
    } finally {
      setLoadingSuppliers(false);
    }
  }, []);

  const fetchEmployeesFromRoute = useCallback(async (): Promise<Employee[] | null> => {
    try {
      const res = await authenticatedFetch('/api/sanity/employees');
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const errCode = typeof errData?.code === 'string' ? errData.code : '';
        const sanitizedMsg = errData?.error || `HTTP ${res.status}: Failed to fetch employees`;
        const isSanityError =
          errCode === 'SANITY_CONFIG_MISSING' ||
          errCode === 'SANITY_WRITE_CONFIG_MISSING' ||
          errCode === 'SANITY_UPSTREAM_ERROR' ||
          errCode === 'SANITY_CONFLICT';

        if (
          !isSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          setEmployees([]);
          setLoading(false);
          onAuthExpiredRef.current?.(sanitizedMsg);
          return null;
        }
        setErrorStatusCode(res.status);
        setError(sanitizedMsg);
        setEmployees([]);
        setLoading(false);
        return null;
      }

      const employeeArray = await res.json();
      const records: any[] = Array.isArray(employeeArray) ? employeeArray : [];

      const cleanField = (val: any) => {
        if (val === null || val === undefined) return 'Not provided';
        const s = String(val).trim();
        return s.length > 0 ? s : 'Not provided';
      };

      const normalizeStatus = (raw: unknown): Employee['status'] => {
        const s = String(raw || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
        if (s === 'on leave' || s === 'onleave') return 'On Leave';
        if (s === 'inactive') return 'Inactive';
        return 'Active';
      };

      const mappedEmps: Employee[] = records.map((item: any, index: number) => {
        const orgTypeRaw = cleanField(item.organizationType).toLowerCase();
        const isSupplierOrg = orgTypeRaw.includes('supplier');
        const orgType = isSupplierOrg ? 'Supplier' : 'Pharmacy';

        let supplierName = undefined;
        let supplierId = undefined;
        if (isSupplierOrg && item.supplierDetails) {
          supplierName = cleanField(item.supplierDetails.companyName);
          supplierId = item.supplierDetails.supplierId || item.supplierDetails._id || undefined;
        } else if (isSupplierOrg && item.relatedSupplier?._ref) {
          supplierId = item.relatedSupplier._ref;
        }

        return {
          id:
            item.employeeId && String(item.employeeId).trim()
              ? String(item.employeeId).trim()
              : item._id || `EMP00${index + 1}`,
          name:
            item.fullName && String(item.fullName).trim()
              ? String(item.fullName).trim()
              : 'Unnamed Staff',
          email: cleanField(item.email),
          phone: cleanField(item.phone),
          role: cleanField(item.designation),
          shift: 'General (09:00 - 17:00)',
          status: normalizeStatus(item.status),
          hireDate: cleanField(item.joiningDate),
          organizationType: orgType,
          supplierId,
          supplierName: isSupplierOrg ? supplierName : undefined,
          relatedSupplier: item.relatedSupplier,
          supplierDetails: item.supplierDetails,
          _id: item._id,
          _rev: item._rev,
        };
      });

      setEmployees(mappedEmps);
      PharmacyService.saveEmployees(mappedEmps);
      onUpdateRef.current();
      setLoading(false);
      setError(null);
      setErrorStatusCode(null);
      return mappedEmps;
    } catch (err: any) {
      setError(err?.message || 'Server route request failed');
      setEmployees([]);
      setLoading(false);
      return null;
    }
  }, []);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setErrorStatusCode(null);
    void fetchEmployeesFromRoute();
    void fetchSuppliersForOptions();
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchEmployeesFromRoute();
        void fetchSuppliersForOptions();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchEmployeesFromRoute, fetchSuppliersForOptions]);

  const filteredEmployees = employees.filter(e => {
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch = 
      !term ||
      (e.name || '').toLowerCase().includes(term) || 
      (e.email || '').toLowerCase().includes(term) ||
      (e.role || '').toLowerCase().includes(term) ||
      (e.supplierName || '').toLowerCase().includes(term) ||
      (e.id || '').toLowerCase().includes(term);

    const matchesOrg = orgFilter === 'All' || e.organizationType === orgFilter;
    const matchesStatus = statusFilter === 'All' || e.status === statusFilter;
    return matchesSearch && matchesOrg && matchesStatus;
  });

  const totalPages = Math.ceil(filteredEmployees.length / itemsPerPage) || 1;
  const paginatedEmployees = filteredEmployees.slice(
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

  const resolveEmployeeSupplierDocId = (emp: Employee): string => {
    if (emp.relatedSupplier?._ref) return emp.relatedSupplier._ref;
    if (emp.supplierDetails?._id) return emp.supplierDetails._id;
    const match = supplierOptions.find(
      (s) => s._id === emp.supplierId || s.supplierId === emp.supplierId
    );
    return match?._id || '';
  };

  const handleOpenAdd = () => {
    setEditingEmployee(null);
    setModalError(null);
    void fetchSuppliersForOptions();
    const firstActiveSupplier =
      supplierOptions.find((s) => s._id && s.status === 'active') ||
      supplierOptions.find((s) => Boolean(s._id));
    setFormData({
      employeeId: '',
      fullName: '',
      email: '',
      phone: '',
      designation: 'Pharmacist',
      status: 'Active',
      joiningDate: new Date().toISOString().split('T')[0],
      organizationType: 'Pharmacy',
      relatedSupplierId: firstActiveSupplier?._id || '',
    });
    setShowAddModal(true);
  };

  const handleOpenEdit = (emp: Employee) => {
    setEditingEmployee(emp);
    setModalError(null);
    void fetchSuppliersForOptions();
    const existingSupplierDocId = resolveEmployeeSupplierDocId(emp);
    const fallbackSupplier =
      supplierOptions.find((s) => s._id && s.status === 'active') ||
      supplierOptions.find((s) => Boolean(s._id));

    setFormData({
      employeeId: emp.id,
      fullName: emp.name === 'Unnamed Staff' ? '' : emp.name,
      email: editableValue(emp.email),
      phone: editableValue(emp.phone),
      designation: editableValue(emp.role),
      status: emp.status,
      joiningDate: editableValue(emp.hireDate),
      organizationType: (emp.organizationType === 'Supplier' ? 'Supplier' : 'Pharmacy') as
        | 'Pharmacy'
        | 'Supplier',
      relatedSupplierId: existingSupplierDocId || fallbackSupplier?._id || '',
    });
    setShowAddModal(true);
  };

  const validateForm = (): boolean => {
    const trimmedId = formData.employeeId.trim();
    if (!trimmedId) {
      setModalError('Employee ID is required.');
      return false;
    }
    if (
      trimmedId.length < 2 ||
      trimmedId.length > 32 ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(trimmedId)
    ) {
      setModalError(
        'Employee ID must be 2–32 characters and start with a letter or number (letters, numbers, hyphens, or underscores only).'
      );
      return false;
    }

    const trimmedName = formData.fullName.trim();
    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 120) {
      setModalError('Full Name must be between 2 and 120 characters.');
      return false;
    }

    const trimmedRole = formData.designation.trim();
    if (!trimmedRole || trimmedRole.length < 2 || trimmedRole.length > 100) {
      setModalError('Role / Designation must be between 2 and 100 characters.');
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
      if (
        !/^\+?[0-9\s\-()]{7,20}$/.test(trimmedPhone) ||
        digits.length < 7 ||
        digits.length > 15
      ) {
        setModalError('Please enter a valid phone number (7–15 digits).');
        return false;
      }
    }

    if (formData.organizationType === 'Supplier' && !formData.relatedSupplierId.trim()) {
      setModalError('Please select a valid Related Supplier for Supplier employees.');
      return false;
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!validateForm()) return;

    const payload: Record<string, unknown> = {
      employeeId: formData.employeeId.trim(),
      fullName: formData.fullName.trim(),
      designation: formData.designation.trim(),
      organizationType: formData.organizationType,
      email: formData.email.trim(),
      phone: formData.phone.trim(),
      joiningDate: formData.joiningDate.trim(),
      status: formData.status,
    };

    if (formData.organizationType === 'Supplier') {
      payload.relatedSupplierId = formData.relatedSupplierId.trim();
    } else if (editingEmployee) {
      payload.relatedSupplierId = null;
    }

    if (editingEmployee) {
      if (!editingEmployee._id) {
        setModalError(
          'Missing Sanity document identifier (_id) for this employee. Please refresh.'
        );
        return;
      }
      if (editingEmployee._rev) {
        payload._rev = editingEmployee._rev;
      }
    }

    setSubmitting(true);
    try {
      const url = editingEmployee
        ? `/api/sanity/employees/${encodeURIComponent(editingEmployee._id!)}`
        : '/api/sanity/employees';
      const method = editingEmployee ? 'PATCH' : 'POST';

      const res = await authenticatedFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg = data?.error || `HTTP ${res.status}: Failed to save employee.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'DUPLICATE_EMPLOYEE_ID' &&
          errCode !== 'INVALID_SUPPLIER_REFERENCE' &&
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

      const editedDocId = editingEmployee?._id;
      setShowAddModal(false);
      setEditingEmployee(null);
      const updatedList = await fetchEmployeesFromRoute();
      if (editedDocId && viewingEmployee?._id === editedDocId && updatedList) {
        const refreshedItem = updatedList.find((item) => item._id === editedDocId);
        if (refreshedItem) {
          setViewingEmployee(refreshedItem);
        }
      }
      showSuccess('Employee saved successfully.');
    } catch (err: any) {
      setModalError(err?.message || 'Unable to save employee to Sanity CMS.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivatingEmployee) return;
    if (!deactivatingEmployee._id) {
      showError('Missing Sanity document identifier (_id). Please refresh and try again.');
      setDeactivatingEmployee(null);
      return;
    }

    setDeactivating(true);
    try {
      const res = await authenticatedFetch(
        `/api/sanity/employees/${encodeURIComponent(deactivatingEmployee._id)}/deactivate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            deactivatingEmployee._rev ? { _rev: deactivatingEmployee._rev } : {}
          ),
        }
      );

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const errCode = typeof data?.code === 'string' ? data.code : '';
        const errMsg = data?.error || `HTTP ${res.status}: Failed to deactivate employee.`;
        const isFirebaseAuthError =
          (res.status === 401 || res.status === 403 || res.status === 503) &&
          !errCode.startsWith('SANITY_') &&
          errCode !== 'VALIDATION_ERROR' &&
          errCode !== 'CONCURRENT_MODIFICATION' &&
          errCode !== 'NOT_FOUND' &&
          errCode !== 'INVALID_REQUEST';

        setDeactivatingEmployee(null);
        if (isFirebaseAuthError) {
          onAuthExpiredRef.current?.(errMsg);
          return;
        }
        showError(errMsg);
        return;
      }

      const targetDocId = deactivatingEmployee._id;
      setDeactivatingEmployee(null);
      const updatedList = await fetchEmployeesFromRoute();
      if (viewingEmployee?._id === targetDocId && updatedList) {
        const refreshedItem = updatedList.find((item) => item._id === targetDocId);
        if (refreshedItem) {
          setViewingEmployee(refreshedItem);
        }
      }
      showSuccess('Employee deactivated successfully.');
    } catch (err: any) {
      setDeactivatingEmployee(null);
      showError(err?.message || 'Unable to deactivate employee in Sanity CMS.');
    } finally {
      setDeactivating(false);
    }
  };

  // Show active Sanity suppliers first, plus any currently linked inactive supplier during edit
  const selectableSuppliers = supplierOptions.filter((s) => {
    if (!s._id) return false;
    if (s.status === 'active') return true;
    return Boolean(editingEmployee && formData.relatedSupplierId === s._id);
  });

  return (
    <div className="space-y-6 max-w-full min-w-0">
      {/* Header Actions & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs min-w-0 max-w-full">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Employee Management</h2>
            {!loading && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                {employees.length} {employees.length === 1 ? 'Staff Member' : 'Staff Members'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">Supervise pharmacy staff and linked supplier representatives in Sanity CMS.</p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-2 w-full sm:w-auto shrink-0 min-w-0">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            title="Refresh Employees"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleOpenAdd}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center justify-center gap-1.5 text-center min-w-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Add Staff</span>
          </button>
        </div>
      </div>

      {/* Upstream Status / Error Banner */}
      {error && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl text-xs space-y-2.5 min-w-0">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Upstream Sanity Status {errorStatusCode ? `(HTTP ${errorStatusCode})` : ''}</span>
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

      {/* Filter & Search Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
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
            placeholder="Search staff by ID, name, email, role..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">Organization:</span>
          {['All', 'Pharmacy', 'Supplier'].map((org) => (
            <button
              key={org}
              onClick={() => {
                setOrgFilter(org);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                orgFilter === org
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {org}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2">
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">Status:</span>
          {['All', 'Active', 'On Leave', 'Inactive'].map((status) => (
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
          <p className="text-xs font-semibold text-slate-700">Fetching employees from Sanity CMS...</p>
        </div>
      ) : filteredEmployees.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No Sanity Staff Members Displayed</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {error 
              ? 'Upstream Sanity request returned an error. Mock records are removed to preserve data authenticity.'
              : 'No staff records matching your filter were returned from Sanity CMS.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Staff Member & ID</th>
                  <th className="py-3.5 px-4">Role & Organization</th>
                  <th className="py-3.5 px-4">Shift / Details</th>
                  <th className="py-3.5 px-4">Contact & Hire Date</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {paginatedEmployees.map((e) => {
                  const isSupplier = e.organizationType === 'Supplier';
                  const supplierCompanyName = isSupplier ? (e.supplierName || e.supplierDetails?.companyName || 'Linked Supplier') : null;
                  const isInactive = String(e.status).toLowerCase() === 'inactive';

                  return (
                    <tr key={e._id || e.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center font-bold text-xs shrink-0">
                            {(e.name || 'Staff').split(' ').map(n => n[0]).join('').slice(0, 2)}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900">{e.name}</span>
                            <p className="text-[10px] text-slate-400 font-mono font-normal">{e.id} · <span className="break-all">{e.email}</span></p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div>
                          <span className="font-semibold text-slate-950">{e.role}</span>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              !isSupplier ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'
                            }`}>
                              {!isSupplier ? 'Pharmacy' : `Supplier (${supplierCompanyName})`}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {!isSupplier ? (
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Pharmacy Staff</span>
                          </div>
                        ) : (
                          <div className="text-slate-500 text-[11px]">
                            Supplier Representative
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-mono text-[11px]">{e.phone}</span>
                          </div>
                          <p className="text-[10px] text-slate-400">Hired: {e.hireDate}</p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          e.status === 'Active' ? 'bg-emerald-50 text-emerald-700' : 
                          e.status === 'On Leave' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {e.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setViewingEmployee(e)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="View Profile"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(e)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                            title="Edit Employee"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setDeactivatingEmployee(e)}
                            disabled={isInactive}
                            className="p-1.5 rounded-lg hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed text-amber-700 transition-colors"
                            title={isInactive ? 'Employee is already inactive' : 'Deactivate Employee'}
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
              Showing <span className="font-semibold">{filteredEmployees.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold">{Math.min(currentPage * itemsPerPage, filteredEmployees.length)}</span> of <span className="font-semibold">{filteredEmployees.length}</span> staff records (Sanity CMS)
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

      {/* View Employee Profile Modal */}
      {viewingEmployee && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center font-bold text-lg">
                  {(viewingEmployee.name || 'Staff').split(' ').map(n => n[0]).join('').slice(0, 2)}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{viewingEmployee.name}</h3>
                  <p className="text-xs text-slate-500 font-mono">ID: {viewingEmployee.id}</p>
                </div>
              </div>
              <button 
                onClick={() => setViewingEmployee(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Role / Designation</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">{viewingEmployee.role}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Organization Type</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {viewingEmployee.organizationType === 'Supplier' ? 'Supplier' : 'Pharmacy'}
                </p>
              </div>
              {viewingEmployee.organizationType === 'Supplier' && (
                <div className="sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Linked Supplier Company</span>
                  <p className="text-xs font-bold text-emerald-700 mt-0.5">
                    {viewingEmployee.supplierName || viewingEmployee.supplierDetails?.companyName || viewingEmployee.supplierId || 'Not provided'}
                  </p>
                </div>
              )}
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Email Address</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 break-all">{viewingEmployee.email}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Phone Number</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5 font-mono text-[11px]">{viewingEmployee.phone}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Joining Date</span>
                <p className="text-xs font-bold text-slate-900 mt-0.5">{viewingEmployee.hireDate}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Employment Status</span>
                <div className="mt-0.5">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    viewingEmployee.status === 'Active'
                      ? 'bg-emerald-50 text-emerald-700'
                      : viewingEmployee.status === 'On Leave'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-200 text-slate-700'
                  }`}>
                    {viewingEmployee.status}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end pt-4 border-t border-slate-100">
              <button
                onClick={() => setViewingEmployee(null)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal (Persistent Sanity CMS) */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingEmployee ? 'Edit Staff Member Record' : 'Register New Employee'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Changes are saved directly to Sanity CMS ({editingEmployee ? editingEmployee.id : 'New Record'}).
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Employee ID *</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={formData.employeeId}
                    onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })}
                    placeholder="e.g. EMP003"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as Employee['status'] })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="Active">Active</option>
                    <option value="On Leave">On Leave</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formData.fullName}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  placeholder="e.g. Dr. Clara Oswald"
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
                    placeholder="clara@rxcare.com"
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
                    placeholder="0771234567"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Organization Type *</label>
                  <select
                    value={formData.organizationType}
                    onChange={(e) => {
                      const nextOrg = e.target.value as 'Pharmacy' | 'Supplier';
                      const firstSupplier =
                        supplierOptions.find((s) => s._id && s.status === 'active') ||
                        supplierOptions.find((s) => Boolean(s._id));
                      setFormData({
                        ...formData,
                        organizationType: nextOrg,
                        relatedSupplierId:
                          nextOrg === 'Supplier'
                            ? formData.relatedSupplierId || firstSupplier?._id || ''
                            : '',
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    <option value="Pharmacy">Pharmacy (Internal Staff)</option>
                    <option value="Supplier">Supplier (Vendor Representative)</option>
                  </select>
                </div>
                {formData.organizationType === 'Supplier' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Related Supplier *</label>
                    <select
                      required
                      disabled={loadingSuppliers && selectableSuppliers.length === 0}
                      value={formData.relatedSupplierId}
                      onChange={(e) => setFormData({ ...formData, relatedSupplierId: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    >
                      <option value="">
                        {loadingSuppliers ? 'Loading suppliers...' : 'Select a supplier...'}
                      </option>
                      {selectableSuppliers.map(s => (
                        <option key={s._id} value={s._id}>
                          {s.supplierId} · {s.companyName}{s.status === 'inactive' ? ' (Inactive)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Role / Designation *</label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={formData.designation}
                      onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                      placeholder="Pharmacist, Pharmacy Assistant..."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    />
                  </div>
                )}
              </div>

              {formData.organizationType === 'Supplier' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Role / Designation *</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                    placeholder="Account Executive, Sales Representative..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Joining Date</label>
                <input
                  type="date"
                  value={formData.joiningDate}
                  onChange={(e) => setFormData({ ...formData, joiningDate: e.target.value })}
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
                      : editingEmployee
                        ? 'Save Changes'
                        : 'Save Employee'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Employee Confirmation Modal */}
      {deactivatingEmployee && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Deactivate Employee</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {deactivatingEmployee.id} · {deactivatingEmployee.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => !deactivating && setDeactivatingEmployee(null)}
                disabled={deactivating}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Are you sure you want to mark this employee as inactive?
              </p>
              <p className="text-amber-900 leading-relaxed">
                The employee record will remain preserved in Sanity CMS so historical records and supplier references remain intact.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deactivating}
                onClick={() => setDeactivatingEmployee(null)}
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
                <span>{deactivating ? 'Deactivating...' : 'Deactivate Employee'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
