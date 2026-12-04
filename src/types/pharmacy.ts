export type ModuleType = 
  | 'dashboard'
  | 'suppliers'
  | 'employees'
  | 'medicines'
  | 'inventory'
  | 'movements'
  | 'reports';

// Sanity-aligned Supplier Schema Types
export interface Supplier {
  supplierId: string;
  companyName: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  status: 'active' | 'inactive';
  _id?: string;
  _rev?: string;
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  shift?: string;
  status: 'Active' | 'On Leave' | 'Inactive' | string;
  hireDate: string;
  licenseNo?: string;
  organizationType: 'Pharmacy' | 'Supplier' | string;
  supplierId?: string;
  supplierName?: string;
  relatedSupplier?: any;
  supplierDetails?: any;
  _id?: string;
  _rev?: string;
}

export interface MedicineBatchItem {
  id: string;
  medicineId: string;
  medicineName: string;
  category: string;
  batchNumber: string;
  supplierId: string;
  supplierDocId?: string;
  supplierName: string;
  unit: string;
  unitPriceLKR: number | string;
  currentQuantity: number | string;
  minStockThreshold: number | string;
  expiryDate: string;
  status: string;
  rawStatus?: string;
  description?: string;
  supplier?: { _ref?: string; _type?: string } | null;
  supplierDetails?: any;
  _id?: string;
  _rev?: string;
  isInactive?: boolean;
  isExpired?: boolean;
  isExpiringSoon?: boolean;
  isOutOfStock?: boolean;
  isLowStock?: boolean;
  isAvailableForDispensing?: boolean;
  daysUntilExpiry?: number | null;
}

export interface Medicine {
  id: string;
  name: string;
  genericName: string;
  category: MedicineBatchItem['category'];
  dosageForm: string;
  strength: string;
  manufacturer: string;
  unitPrice: number;
  minStockLevel: number;
  description: string;
  requiresPrescription: boolean;
}

export interface InventoryBatch {
  id: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  quantity: number;
  expiryDate: string;
  supplierId: string;
  supplierName: string;
  storageLocation: string;
  purchasePrice: number;
  receivedDate: string;
  status: 'Normal' | 'Low Stock' | 'Expiring Soon' | 'Expired';
}

export type RawSanityMovementType =
  | 'stockIn'
  | 'stockOut'
  | 'adjustmentIncrease'
  | 'adjustmentDecrease';

export type DisplayMovementType =
  | 'Stock In'
  | 'Stock Out'
  | 'Adjustment Increase'
  | 'Adjustment Decrease'
  | 'Unknown Movement Type';

export interface StockMovementMedicineDetails {
  _id: string;
  medicineId?: string | null;
  medicineName?: string | null;
  batchNumber?: string | null;
  unit?: string | null;
}

export interface StockMovementSupplierDetails {
  _id: string;
  supplierId?: string | null;
  companyName?: string | null;
}

export interface StockMovement {
  id: string;
  _id?: string;
  rawMovementType: string;
  movementType: DisplayMovementType | string;
  movementDirection: 'increase' | 'decrease' | 'unknown';
  quantity: number | null;
  rawQuantity?: unknown;
  quantityDisplay: string;
  unit: string;
  medicineRefId: string | null;
  medicine?: { _ref?: string; _type?: string } | null;
  medicineDetails?: StockMovementMedicineDetails | null;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  supplierRefId: string | null;
  supplier?: { _ref?: string; _type?: string } | null;
  supplierDetails?: StockMovementSupplierDetails | null;
  supplierDisplay: string;
  supplierOrDepartment: string;
  referenceNo: string;
  referenceNumber?: string | null;
  movementDate: string | null;
  timestamp: string;
  colomboDateKey: string | null;
  performedBy?: string;
  notes: string;
  isLocalDemo?: boolean;
}

export interface SystemNotification {
  id: string;
  type: 'alert' | 'warning' | 'info';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  linkModule?: ModuleType;
}

export interface DashboardStats {
  totalSuppliers: number;
  totalEmployees: number;
  totalMedicines: number;
  totalInventoryStock: number;
  lowStockCount: number;
  nearExpiryCount: number;
  expiredCount: number;
  totalInventoryValueLKR: number;
}
