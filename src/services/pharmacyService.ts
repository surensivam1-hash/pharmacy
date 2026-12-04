import { Supplier, Employee, MedicineBatchItem, StockMovement, SystemNotification, DashboardStats, Medicine, InventoryBatch } from '../types/pharmacy';
import { evaluateMedicineBatchAlert } from '../lib/medicineAlerts';

// Empty defaults: live data is loaded strictly from authenticated /api/sanity/* routes
const INITIAL_SUPPLIERS: Supplier[] = [];
const INITIAL_EMPLOYEES: Employee[] = [];
const INITIAL_MEDICINE_BATCHES: MedicineBatchItem[] = [];
const INITIAL_MOVEMENTS: StockMovement[] = [];
const INITIAL_NOTIFICATIONS: SystemNotification[] = [];

const PHARMACY_CACHE_KEYS = [
  'suppliers',
  'employees',
  'medicine_batches',
  'movements',
  'notifications',
] as const;

const getStoredData = <T>(key: string, initialData: T): T => {
  if (typeof window === 'undefined') return initialData;
  try {
    const item = window.sessionStorage.getItem(`pharmacy_${key}`);
    return item ? JSON.parse(item) : initialData;
  } catch {
    return initialData;
  }
};

const setStoredData = <T>(key: string, data: T): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`pharmacy_${key}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
};

export const calculateBatchStatus = (
  quantity: number | string,
  minThreshold: number | string,
  expiryDateStr: string,
  rawStatus?: string
): MedicineBatchItem['status'] => {
  return evaluateMedicineBatchAlert({
    currentQuantity: quantity,
    minimumStockThreshold: minThreshold,
    expiryDate: expiryDateStr,
    rawStatus,
  }).status;
};

export const PharmacyService = {
  clearCachedData: () => {
    if (typeof window === 'undefined') return;
    for (const key of PHARMACY_CACHE_KEYS) {
      try {
        window.sessionStorage.removeItem(`pharmacy_${key}`);
      } catch {
        // Ignore cleanup errors
      }
      try {
        window.localStorage.removeItem(`pharmacy_${key}`);
      } catch {
        // Ignore cleanup errors
      }
    }
  },
  // Suppliers
  getSuppliers: (): Supplier[] => getStoredData('suppliers', INITIAL_SUPPLIERS),
  saveSuppliers: (suppliers: Supplier[]) => setStoredData('suppliers', suppliers),
  
  addSupplier: (supplier: Omit<Supplier, 'supplierId'>): Supplier => {
    const suppliers = PharmacyService.getSuppliers();
    const newId = `SUP-00${suppliers.length + 1}`;
    const newSupplier: Supplier = {
      ...supplier,
      supplierId: newId,
    };
    const updated = [newSupplier, ...suppliers];
    PharmacyService.saveSuppliers(updated);
    return newSupplier;
  },

  updateSupplier: (supplierId: string, updatedFields: Partial<Supplier>) => {
    const suppliers = PharmacyService.getSuppliers();
    const updated = suppliers.map(s => s.supplierId === supplierId ? { ...s, ...updatedFields } : s);
    PharmacyService.saveSuppliers(updated);
  },

  deleteSupplier: (supplierId: string) => {
    const suppliers = PharmacyService.getSuppliers();
    PharmacyService.saveSuppliers(suppliers.filter(s => s.supplierId !== supplierId));
    const employees = PharmacyService.getEmployees();
    const updatedEmps = employees.map(e => e.supplierId === supplierId ? { ...e, supplierId: undefined, supplierName: undefined, organizationType: 'Pharmacy' as const } : e);
    PharmacyService.saveEmployees(updatedEmps);
  },

  // Employees
  getEmployees: (): Employee[] => getStoredData('employees', INITIAL_EMPLOYEES),
  saveEmployees: (employees: Employee[]) => setStoredData('employees', employees),

  addEmployee: (employee: Omit<Employee, 'id'>): Employee => {
    const employees = PharmacyService.getEmployees();
    const newId = `EMP-00${employees.length + 1}`;
    const newEmp: Employee = { ...employee, id: newId };
    const updated = [newEmp, ...employees];
    PharmacyService.saveEmployees(updated);
    return newEmp;
  },

  updateEmployee: (id: string, updatedFields: Partial<Employee>) => {
    const employees = PharmacyService.getEmployees();
    const updated = employees.map(e => e.id === id ? { ...e, ...updatedFields } : e);
    PharmacyService.saveEmployees(updated);
  },

  deleteEmployee: (id: string) => {
    const employees = PharmacyService.getEmployees();
    PharmacyService.saveEmployees(employees.filter(e => e.id !== id));
  },

  // Medicine Batches
  getMedicineBatches: (): MedicineBatchItem[] => getStoredData('medicine_batches', INITIAL_MEDICINE_BATCHES),
  saveMedicineBatches: (batches: MedicineBatchItem[]) => setStoredData('medicine_batches', batches),

  addMedicineBatch: (batch: Omit<MedicineBatchItem, 'id' | 'status'>): { success: boolean; message: string; batch?: MedicineBatchItem } => {
    const batches = PharmacyService.getMedicineBatches();
    
    if (Number(batch.currentQuantity || 0) < 0) {
      return { success: false, message: 'Stock quantity cannot be negative.' };
    }

    const existing = batches.find(b => b.medicineId.trim().toUpperCase() === batch.medicineId.trim().toUpperCase() && b.batchNumber.trim().toUpperCase() === batch.batchNumber.trim().toUpperCase());
    if (existing) {
      return { success: false, message: `Duplicate entry: Medicine ID "${batch.medicineId}" with Batch Number "${batch.batchNumber}" already exists.` };
    }

    const newId = `MED-BAT-${Math.floor(100 + Math.random() * 900)}`;
    const status = calculateBatchStatus(batch.currentQuantity, batch.minStockThreshold, batch.expiryDate);

    const newBatch: MedicineBatchItem = {
      ...batch,
      id: newId,
      status
    };

    const updated = [newBatch, ...batches];
    PharmacyService.saveMedicineBatches(updated);
    return { success: true, message: 'Medicine batch successfully added.', batch: newBatch };
  },

  updateMedicineBatch: (id: string, updatedFields: Partial<MedicineBatchItem>): { success: boolean; message: string } => {
    const batches = PharmacyService.getMedicineBatches();
    
    if (updatedFields.currentQuantity !== undefined && Number(updatedFields.currentQuantity || 0) < 0) {
      return { success: false, message: 'Stock quantity cannot be negative.' };
    }

    const updated = batches.map(b => {
      if (b.id === id) {
        const merged = { ...b, ...updatedFields };
        const status = calculateBatchStatus(merged.currentQuantity, merged.minStockThreshold, merged.expiryDate);
        return { ...merged, status };
      }
      return b;
    });

    PharmacyService.saveMedicineBatches(updated);
    return { success: true, message: 'Medicine batch successfully updated.' };
  },

  deleteMedicineBatch: (id: string) => {
    const batches = PharmacyService.getMedicineBatches();
    PharmacyService.saveMedicineBatches(batches.filter(b => b.id !== id));
  },

  // Legacy mappings for compatibility
  getMedicines: (): Medicine[] => {
    const batches = PharmacyService.getMedicineBatches();
    const map = new Map<string, Medicine>();
    batches.forEach(b => {
      if (!map.has(b.medicineId)) {
        map.set(b.medicineId, {
          id: b.medicineId,
          name: b.medicineName,
          genericName: b.medicineName,
          category: b.category,
          dosageForm: b.unit,
          strength: 'Standard',
          manufacturer: b.supplierName,
          unitPrice: Number(b.unitPriceLKR || 0),
          minStockLevel: Number(b.minStockThreshold || 0),
          description: b.description || '',
          requiresPrescription: true
        });
      }
    });
    return Array.from(map.values());
  },

  getInventoryBatches: (): InventoryBatch[] => {
    const batches = PharmacyService.getMedicineBatches();
    return batches.map(b => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineName: b.medicineName,
      batchNumber: b.batchNumber,
      quantity: Number(b.currentQuantity || 0),
      expiryDate: b.expiryDate,
      supplierId: b.supplierId,
      supplierName: b.supplierName,
      storageLocation: 'Warehouse Main',
      purchasePrice: Number(b.unitPriceLKR || 0) * 0.7,
      receivedDate: '2026-01-01',
      status: b.status as InventoryBatch['status']
    }));
  },

  // Stock Movements (Read-only Sanity cache; never mutates medicine inventory)
  getStockMovements: (): StockMovement[] => {
    const stored = getStoredData<StockMovement[]>('movements', INITIAL_MOVEMENTS);
    return Array.isArray(stored) ? stored.filter(m => Boolean(m._id) && !m.isLocalDemo) : [];
  },
  saveStockMovements: (movements: StockMovement[]) => {
    const sanityOnly = Array.isArray(movements) ? movements.filter(m => Boolean(m._id) && !m.isLocalDemo) : [];
    setStoredData('movements', sanityOnly);
  },

  // Notifications
  getNotifications: (): SystemNotification[] => getStoredData('notifications', INITIAL_NOTIFICATIONS),
  saveNotifications: (notifs: SystemNotification[]) => setStoredData('notifications', notifs),
  
  markNotificationRead: (id: string) => {
    const notifs = PharmacyService.getNotifications();
    PharmacyService.saveNotifications(notifs.map(n => n.id === id ? { ...n, read: true } : n));
  },

  // Dashboard Stats
  getDashboardStats: (): DashboardStats => {
    const suppliers = PharmacyService.getSuppliers();
    const employees = PharmacyService.getEmployees();
    const batches = PharmacyService.getMedicineBatches();

    const activeBatches = batches.filter(
      (b) => !b.isInactive && b.status !== 'Inactive'
    );
    const usableBatches = activeBatches.filter(
      (b) => !b.isExpired && b.status !== 'Expired'
    );

    const totalInventoryStock = usableBatches.reduce(
      (sum, b) => sum + Number(b.currentQuantity || 0),
      0
    );
    const lowStockCount = activeBatches.filter(
      (b) => Boolean(b.isLowStock) || b.status === 'Low Stock'
    ).length;
    const nearExpiryCount = activeBatches.filter(
      (b) => Boolean(b.isExpiringSoon) || b.status === 'Expiring Soon'
    ).length;
    const expiredCount = activeBatches.filter(
      (b) => Boolean(b.isExpired) || b.status === 'Expired'
    ).length;
    const totalInventoryValueLKR = usableBatches.reduce(
      (sum, b) =>
        sum + Number(b.currentQuantity || 0) * Number(b.unitPriceLKR || 0),
      0
    );

    return {
      totalSuppliers: suppliers.filter(s => s.status === 'active').length,
      totalEmployees: employees.filter(e => e.status === 'Active').length,
      totalMedicines: new Set(usableBatches.map(b => b.medicineId)).size,
      totalInventoryStock,
      lowStockCount,
      nearExpiryCount,
      expiredCount,
      totalInventoryValueLKR
    };
  }
};
