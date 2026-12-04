'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { Sidebar } from '../src/components/layout/Sidebar';
import { TopNav } from '../src/components/layout/TopNav';
import { AdminLoginScreen, AuthenticatedAdminUser } from '../src/components/auth/AdminLoginScreen';
import { DashboardModule } from '../src/components/modules/DashboardModule';
import { SupplierManagementModule } from '../src/components/modules/SupplierManagementModule';
import { EmployeeManagementModule } from '../src/components/modules/EmployeeManagementModule';
import { MedicineInventoryModule } from '../src/components/modules/MedicineInventoryModule';
import { StockMovementsModule } from '../src/components/modules/StockMovementsModule';
import { ReportsModule } from '../src/components/modules/ReportsModule';
import { PharmacyService } from '../src/services/pharmacyService';
import { mapSanityStockMovements } from '../src/lib/stockMovements';
import { mapSanityMedicines } from '../src/lib/medicineAlerts';
import {
  authenticatedFetch,
  signOutFirebase,
  subscribeToAuthChanges,
  waitForFirebaseAuthReady,
} from '../src/lib/firebaseClient';
import { 
  ModuleType, 
  Supplier, 
  Employee, 
  MedicineBatchItem, 
  StockMovement, 
  SystemNotification, 
  DashboardStats 
} from '../src/types/pharmacy';

const EMPTY_STATS: DashboardStats = {
  totalSuppliers: 0,
  totalEmployees: 0,
  totalMedicines: 0,
  totalInventoryStock: 0,
  lowStockCount: 0,
  nearExpiryCount: 0,
  expiredCount: 0,
  totalInventoryValueLKR: 0,
};

type AuthStatus = 'checking' | 'unauthenticated' | 'authenticated';

export default function PharmacyDashboardPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [adminUser, setAdminUser] = useState<AuthenticatedAdminUser | null>(null);
  const [setupRequired, setSetupRequired] = useState<boolean>(false);
  const [setupMessage, setSetupMessage] = useState<string | undefined>(undefined);
  const [missingVars, setMissingVars] = useState<string[]>([]);
  const [setupCode, setSetupCode] = useState<string | undefined>(undefined);
  const [initialAccessDenied, setInitialAccessDenied] = useState<string | null>(null);
  const [initialSessionNotice, setInitialSessionNotice] = useState<string | null>(null);
  const [signOutBusy, setSignOutBusy] = useState<boolean>(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const authActiveRef = useRef<boolean>(false);

  const [currentModule, setCurrentModule] = useState<ModuleType>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Deterministic SSR-safe initial states (prevents localStorage hydration mismatch)
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [medicineBatches, setMedicineBatches] = useState<MedicineBatchItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);

  const clearInMemoryData = useCallback(() => {
    PharmacyService.clearCachedData();
    setSuppliers([]);
    setEmployees([]);
    setMedicineBatches([]);
    setMovements([]);
    setNotifications([]);
    setStats(EMPTY_STATS);
  }, []);

  const loadData = useCallback(() => {
    setSuppliers(PharmacyService.getSuppliers());
    setEmployees(PharmacyService.getEmployees());
    setMedicineBatches(PharmacyService.getMedicineBatches());
    setMovements(PharmacyService.getStockMovements());
    setNotifications(PharmacyService.getNotifications());
    setStats(PharmacyService.getDashboardStats());
  }, []);

  const handleAuthExpired = useCallback(
    (notice?: string) => {
      authActiveRef.current = false;
      clearInMemoryData();
      setAdminUser(null);
      setAuthStatus('unauthenticated');
      setInitialAccessDenied(null);
      setInitialSessionNotice(
        notice || 'Your administrator authentication is no longer valid. Please sign in again.'
      );
      setSignOutError(null);
      signOutFirebase().catch(() => {});
    },
    [clearInMemoryData]
  );

  // Restore Firebase client auth state on load/refresh, check server config, and verify ID token
  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};

    (async () => {
      try {
        const restoredUser = await waitForFirebaseAuthReady();
        if (cancelled) return;

        let res: Response;
        if (restoredUser) {
          const token = await restoredUser.getIdToken(false);
          res = await fetch('/api/auth/verify', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          if (res.status === 401) {
            const refreshedToken = await restoredUser.getIdToken(true);
            res = await fetch('/api/auth/verify', {
              headers: { Authorization: `Bearer ${refreshedToken}` },
              cache: 'no-store',
            });
          }
        } else {
          res = await fetch('/api/auth/verify', { cache: 'no-store' });
        }

        const data = await res.json().catch(() => null);
        if (cancelled) return;

        if (res.ok && data?.authenticated && data?.user) {
          authActiveRef.current = true;
          setSetupRequired(false);
          setSetupMessage(undefined);
          setMissingVars([]);
          setSetupCode(undefined);
          setInitialAccessDenied(null);
          setInitialSessionNotice(null);
          setAdminUser(data.user);
          setAuthStatus('authenticated');
        } else {
          if (restoredUser) {
            await signOutFirebase();
          }
          authActiveRef.current = false;
          clearInMemoryData();
          setAdminUser(null);
          setAuthStatus('unauthenticated');
          setSetupRequired(Boolean(data?.setupRequired));
          setSetupMessage(data?.setupMessage);
          setMissingVars(Array.isArray(data?.missingVars) ? data.missingVars : []);
          setSetupCode(typeof data?.code === 'string' ? data.code : undefined);

          if (res.status === 403) {
            setInitialAccessDenied(data?.error || 'Access denied: Unauthorized account.');
          } else if (
            !data?.setupRequired &&
            data?.code &&
            data.code !== 'MISSING_TOKEN'
          ) {
            setInitialSessionNotice(data?.error || null);
          }
        }

        unsubscribe = subscribeToAuthChanges((currentUser) => {
          if (cancelled) return;
          if (!currentUser && authActiveRef.current) {
            authActiveRef.current = false;
            clearInMemoryData();
            setAdminUser(null);
            setAuthStatus('unauthenticated');
            setInitialSessionNotice('You have been signed out.');
          }
        });
      } catch {
        if (cancelled) return;
        authActiveRef.current = false;
        clearInMemoryData();
        setAdminUser(null);
        setAuthStatus('unauthenticated');
        setInitialSessionNotice('Unable to verify authentication with server. Please try signing in.');
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [clearInMemoryData]);

  // Load cached local data and sync with protected Sanity endpoints ONLY when authenticated
  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return;
    }

    let cancelled = false;
    authActiveRef.current = true;

    Promise.resolve().then(() => {
      if (!cancelled && authActiveRef.current) {
        loadData();
      }
    });

    const handleProtectedResponse = async (res: Response) => {
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const errCode = typeof errData?.code === 'string' ? errData.code : '';
        const isSanityError =
          errCode === 'SANITY_CONFIG_MISSING' ||
          errCode === 'SANITY_WRITE_CONFIG_MISSING' ||
          errCode === 'SANITY_UPSTREAM_ERROR' ||
          errCode === 'SANITY_CONFLICT';

        if (
          !isSanityError &&
          (res.status === 401 || res.status === 403 || res.status === 503)
        ) {
          if (!cancelled) {
            if (res.status === 503) {
              setSetupRequired(true);
              setSetupMessage(errData?.error);
            }
            handleAuthExpired(errData?.error);
          }
        }
        return null;
      }
      return res.json();
    };

    authenticatedFetch('/api/sanity/suppliers')
      .then(handleProtectedResponse)
      .then((records: any[] | null) => {
        if (cancelled || !authActiveRef.current) return;
        if (Array.isArray(records)) {
          const cleanField = (val: any) => {
            if (val === null || val === undefined) return 'Not provided';
            const s = String(val).trim();
            return s.length > 0 ? s : 'Not provided';
          };

          const mapped: Supplier[] = records.map((item: any, index: number) => ({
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
          PharmacyService.saveSuppliers(mapped);
          setSuppliers(mapped);
          setStats(PharmacyService.getDashboardStats());
        }
      })
      .catch(() => {});

    authenticatedFetch('/api/sanity/employees')
      .then(handleProtectedResponse)
      .then((records: any[] | null) => {
        if (cancelled || !authActiveRef.current) return;
        if (Array.isArray(records)) {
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
              supplierName = item.supplierDetails.companyName || undefined;
              supplierId = item.supplierDetails.supplierId || item.supplierDetails._id || undefined;
            } else if (isSupplierOrg && item.relatedSupplier?._ref) {
              supplierId = item.relatedSupplier._ref;
            }

            return {
              id: item.employeeId && String(item.employeeId).trim() ? String(item.employeeId).trim() : (item._id || `EMP00${index + 1}`),
              name: item.fullName && String(item.fullName).trim() ? String(item.fullName).trim() : 'Unnamed Staff',
              email: cleanField(item.email),
              phone: cleanField(item.phone),
              role: cleanField(item.designation),
              shift: 'General (09:00 - 17:00)',
              status: normalizeStatus(item.status),
              hireDate: cleanField(item.joiningDate),
              organizationType: orgType,
              supplierId,
              supplierName,
              relatedSupplier: item.relatedSupplier,
              supplierDetails: item.supplierDetails,
              _id: item._id,
              _rev: item._rev
            };
          });

          PharmacyService.saveEmployees(mappedEmps);
          setEmployees(mappedEmps);
          setStats(PharmacyService.getDashboardStats());
        }
      })
      .catch(() => {});

    authenticatedFetch('/api/sanity/medicines')
      .then(handleProtectedResponse)
      .then((records: any[] | null) => {
        if (cancelled || !authActiveRef.current) return;
        if (Array.isArray(records)) {
          const mappedMeds = mapSanityMedicines(records);
          PharmacyService.saveMedicineBatches(mappedMeds);
          setMedicineBatches(mappedMeds);
          setStats(PharmacyService.getDashboardStats());
        }
      })
      .catch(() => {});

    authenticatedFetch('/api/sanity/stock-movements')
      .then(handleProtectedResponse)
      .then((records: any[] | null) => {
        if (cancelled || !authActiveRef.current) return;
        if (Array.isArray(records)) {
          const mappedMovements = mapSanityStockMovements(records);
          PharmacyService.saveStockMovements(mappedMovements);
          setMovements(mappedMovements);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [authStatus, loadData, handleAuthExpired]);

  const handleAuthenticated = (user: AuthenticatedAdminUser) => {
    authActiveRef.current = true;
    setAdminUser(user);
    setSetupRequired(false);
    setSetupMessage(undefined);
    setMissingVars([]);
    setSetupCode(undefined);
    setInitialAccessDenied(null);
    setInitialSessionNotice(null);
    setSignOutError(null);
    setAuthStatus('authenticated');
  };

  const handleSignOut = async () => {
    setSignOutBusy(true);
    setSignOutError(null);

    try {
      await signOutFirebase();
      authActiveRef.current = false;
      clearInMemoryData();
      setAdminUser(null);
      setAuthStatus('unauthenticated');
      setInitialAccessDenied(null);
      setInitialSessionNotice('You have been signed out.');
    } catch {
      setSignOutError('Unable to complete sign out. Please try again.');
    } finally {
      setSignOutBusy(false);
    }
  };

  const handleMarkNotificationRead = (id: string) => {
    PharmacyService.markNotificationRead(id);
    loadData();
  };

  const getModuleTitle = (mod: ModuleType): string => {
    switch (mod) {
      case 'dashboard': return 'Dashboard Overview';
      case 'suppliers': return 'Supplier Management';
      case 'employees': return 'Employee Management';
      case 'medicines': return 'Medicine Catalog & Inventory';
      case 'inventory': return 'Inventory Batches & Stock';
      case 'movements': return 'Stock Movements & Audit';
      case 'reports': return 'Reports & Analytics';
      default: return 'Pharmacy System';
    }
  };

  if (authStatus === 'checking') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-white">
        <div className="w-12 h-12 rounded-2xl bg-emerald-600 flex items-center justify-center shadow-lg shadow-emerald-950/50 mb-4">
          <ShieldCheck className="w-6 h-6 text-white" />
        </div>
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-200">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Verifying administrator authentication...</span>
        </div>
        <p className="text-xs text-slate-400 mt-1.5">RxCare Pharmacy Management System</p>
      </div>
    );
  }

  if (authStatus !== 'authenticated' || !adminUser) {
    return (
      <AdminLoginScreen
        setupRequired={setupRequired}
        setupMessage={setupMessage}
        missingVars={missingVars}
        setupCode={setupCode}
        initialAccessDenied={initialAccessDenied}
        initialSessionNotice={initialSessionNotice}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden font-sans antialiased text-slate-800">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar
          currentModule={currentModule}
          onSelectModule={setCurrentModule}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
        />
      </div>

      {/* Mobile Sidebar Overlay */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden bg-slate-900/50 backdrop-blur-xs">
          <div className="w-64 bg-slate-900 h-full flex flex-col shadow-2xl">
            <Sidebar
              currentModule={currentModule}
              onSelectModule={(mod) => {
                setCurrentModule(mod);
                setMobileSidebarOpen(false);
              }}
              collapsed={false}
              onToggleCollapse={() => setMobileSidebarOpen(false)}
            />
          </div>
          <div className="flex-1" onClick={() => setMobileSidebarOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav
          notifications={notifications}
          onMarkNotificationRead={handleMarkNotificationRead}
          onSelectModule={setCurrentModule}
          onToggleMobileSidebar={() => setMobileSidebarOpen(true)}
          activeModuleTitle={getModuleTitle(currentModule)}
          adminUser={adminUser}
          onSignOut={handleSignOut}
          signOutBusy={signOutBusy}
          signOutError={signOutError}
        />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {currentModule === 'dashboard' && (
            <DashboardModule
              stats={stats}
              batches={medicineBatches}
              movements={movements}
              onNavigate={setCurrentModule}
            />
          )}
          {currentModule === 'suppliers' && (
            <SupplierManagementModule
              suppliers={suppliers}
              onUpdate={loadData}
              onAuthExpired={handleAuthExpired}
            />
          )}
          {currentModule === 'employees' && (
            <EmployeeManagementModule
              employees={employees}
              suppliers={suppliers}
              onUpdate={loadData}
              onAuthExpired={handleAuthExpired}
            />
          )}
          {(currentModule === 'medicines' || currentModule === 'inventory') && (
            <MedicineInventoryModule
              batches={medicineBatches}
              suppliers={suppliers}
              onUpdate={loadData}
              onAuthExpired={handleAuthExpired}
            />
          )}
          {currentModule === 'movements' && (
            <StockMovementsModule
              movements={movements}
              batches={medicineBatches}
              employees={employees}
              onUpdate={loadData}
              onAuthExpired={handleAuthExpired}
            />
          )}
          {currentModule === 'reports' && (
            <ReportsModule
              batches={medicineBatches}
              suppliers={suppliers}
              employees={employees}
              movements={movements}
            />
          )}
        </main>
      </div>
    </div>
  );
}
