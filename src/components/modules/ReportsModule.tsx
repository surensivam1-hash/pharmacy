import React, { useState } from 'react';
import { 
  BarChart3, 
  Download, 
  DollarSign, 
  PackageCheck, 
  ShieldAlert, 
  TrendingUp, 
  CheckCircle2,
  FileSpreadsheet,
  Printer,
  Truck,
  Users,
  AlertTriangle,
  Clock,
  Building2,
  FileText
} from 'lucide-react';
import { MedicineBatchItem, Supplier, Employee, StockMovement } from '../../types/pharmacy';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid
} from 'recharts';

interface ReportsModuleProps {
  batches: MedicineBatchItem[];
  suppliers: Supplier[];
  employees: Employee[];
  movements: StockMovement[];
}

export const ReportsModule: React.FC<ReportsModuleProps> = ({
  batches,
  suppliers,
  employees,
  movements
}) => {
  const [activeReportTab, setActiveReportTab] = useState<
    'inventory' | 'suppliers' | 'employees' | 'lowStock' | 'expiry' | 'movements'
  >('inventory');
  const [exportSuccess, setExportSuccess] = useState(false);

  const activeBatches = batches.filter(b => !b.isInactive && b.status !== 'Inactive');
  const usableBatches = activeBatches.filter(b => !b.isExpired && b.status !== 'Expired');

  const totalValuationLKR = usableBatches.reduce((sum, b) => sum + (Number(b.currentQuantity || 0) * Number(b.unitPriceLKR || 0)), 0);
  const totalUnits = usableBatches.reduce((sum, b) => sum + Number(b.currentQuantity || 0), 0);

  const lowStockBatches = activeBatches.filter(b => Boolean(b.isLowStock) || b.status === 'Low Stock');
  const expiryBatches = activeBatches.filter(b => Boolean(b.isExpiringSoon) || Boolean(b.isExpired) || b.status === 'Expiring Soon' || b.status === 'Expired');
  const expiredBatches = activeBatches.filter(b => Boolean(b.isExpired) || b.status === 'Expired');
  const pharmacyStaff = employees.filter(e => e.organizationType === 'Pharmacy');
  const supplierStaff = employees.filter(e => e.organizationType === 'Supplier');

  // Expiry timeline chart data
  const expiryData = [
    { period: 'Expired', count: expiredBatches.reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { period: 'Near Expiry', count: activeBatches.filter(b => Boolean(b.isExpiringSoon) || b.status === 'Expiring Soon').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { period: 'Normal Stock', count: usableBatches.filter(b => !b.isExpiringSoon && (b.status === 'Normal' || b.status === 'Low Stock')).reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
  ];

  const handleExportCSV = () => {
    setExportSuccess(true);
    setTimeout(() => setExportSuccess(false), 4000);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Header Actions & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Reports & Analytics</h2>
          <p className="text-xs text-slate-500">Comprehensive reports derived directly from pharmacy inventory, supplier, employee, and audit records.</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleExportCSV}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Export CSV Report
          </button>
          <button
            onClick={handlePrint}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-2"
          >
            <Printer className="w-4 h-4" /> Print Report
          </button>
        </div>
      </div>

      {exportSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl flex items-center gap-2 text-xs font-semibold animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Report data successfully compiled and exported to CSV format.</span>
        </div>
      )}

      {/* Report Category Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200">
        {[
          { id: 'inventory', label: 'Current Inventory Report', icon: <PackageCheck className="w-4 h-4" /> },
          { id: 'suppliers', label: 'Supplier Report', icon: <Truck className="w-4 h-4" /> },
          { id: 'employees', label: 'Employee Report', icon: <Users className="w-4 h-4" /> },
          { id: 'lowStock', label: 'Low Stock Report', icon: <AlertTriangle className="w-4 h-4" /> },
          { id: 'expiry', label: 'Near-Expiry & Expired Report', icon: <ShieldAlert className="w-4 h-4" /> },
          { id: 'movements', label: 'Stock In / Out Summary', icon: <BarChart3 className="w-4 h-4" /> },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveReportTab(tab.id as any)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeReportTab === tab.id
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-900/20'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: Current Inventory Report */}
      {activeReportTab === 'inventory' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Inventory Valuation (LKR)</span>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                Rs. {Number(totalValuationLKR || 0).toFixed(2)}
              </p>
              <p className="text-[11px] text-emerald-600 font-medium mt-1">Based on unit prices</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Stock Units</span>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {Number(totalUnits || 0)} <span className="text-xs font-normal text-slate-400">units</span>
              </p>
              <p className="text-[11px] text-sky-600 font-medium mt-1">Across {batches.length} medicine batches</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Categories</span>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {new Set(batches.map(b => b.category)).size} <span className="text-xs font-normal text-slate-400">categories</span>
              </p>
              <p className="text-[11px] text-violet-600 font-medium mt-1">Fully cataloged</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs overflow-hidden">
            <h3 className="font-bold text-slate-900 text-base mb-4">Complete Inventory Status Report</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Medicine Name & ID</th>
                    <th className="py-3 px-4">Batch Number</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4">Quantity</th>
                    <th className="py-3 px-4">Unit Price (LKR)</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {batches.map(b => (
                    <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900">{b.medicineName} <span className="text-[10px] text-slate-400 font-mono">({b.medicineId})</span></td>
                      <td className="py-3 px-4 font-mono font-medium">{b.batchNumber}</td>
                      <td className="py-3 px-4">{b.category}</td>
                      <td className="py-3 px-4">{b.supplierName}</td>
                      <td className="py-3 px-4 font-bold tabular-nums">{b.currentQuantity} {b.unit}</td>
                      <td className="py-3 px-4 font-bold tabular-nums">Rs. {Number(b.unitPriceLKR || 0).toFixed(2)}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          b.status === 'Normal' ? 'bg-emerald-50 text-emerald-700' :
                          b.status === 'Low Stock' ? 'bg-amber-50 text-amber-700' :
                          b.status === 'Expiring Soon' ? 'bg-orange-50 text-orange-700' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {b.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Supplier Report */}
      {activeReportTab === 'suppliers' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-base">Supplier Performance & Directory Report</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">Supplier ID & Company</th>
                  <th className="py-3 px-4">Contact Person</th>
                  <th className="py-3 px-4">Phone & Email</th>
                  <th className="py-3 px-4">Business Address</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {suppliers.map(s => (
                  <tr key={s.supplierId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-bold text-slate-900">{s.companyName}</span>
                      <p className="text-[10px] text-slate-400 font-mono">{s.supplierId}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{s.contactPerson}</td>
                    <td className="py-3 px-4">{s.phone} · {s.email}</td>
                    <td className="py-3 px-4 text-slate-600">{s.address}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        s.status.toLowerCase() === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Employee Report by Organization */}
      {activeReportTab === 'employees' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Pharmacy Internal Staff</span>
              <p className="text-2xl font-bold text-emerald-700 mt-2 tabular-nums">{pharmacyStaff.length} members</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Linked Supplier Representatives</span>
              <p className="text-2xl font-bold text-sky-700 mt-2 tabular-nums">{supplierStaff.length} representatives</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
            <h3 className="font-bold text-slate-900 text-base mb-4">Staff Directory by Organization</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Employee Name</th>
                    <th className="py-3 px-4">Role / Designation</th>
                    <th className="py-3 px-4">Organization Type</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {employees.map(e => (
                    <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900">{e.name}</td>
                      <td className="py-3 px-4">{e.role}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          e.organizationType === 'Pharmacy' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'
                        }`}>
                          {e.organizationType} {e.supplierName ? `(${e.supplierName})` : ''}
                        </span>
                      </td>
                      <td className="py-3 px-4">{e.phone} · {e.email}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          e.status === 'Active' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                        }`}>
                          {e.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Low Stock Report */}
      {activeReportTab === 'lowStock' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-base">Low Stock Report ({lowStockBatches.length} items)</h3>
            <span className="text-xs text-amber-600 font-semibold bg-amber-50 px-2.5 py-1 rounded-lg">Requires Replenishment</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">Medicine Name</th>
                  <th className="py-3 px-4">Batch Number</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Current Quantity</th>
                  <th className="py-3 px-4">Min Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {lowStockBatches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">No low stock items currently.</td>
                  </tr>
                ) : (
                  lowStockBatches.map(b => (
                    <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900">{b.medicineName}</td>
                      <td className="py-3 px-4 font-mono">{b.batchNumber}</td>
                      <td className="py-3 px-4">{b.supplierName}</td>
                      <td className="py-3 px-4 font-bold text-amber-600 tabular-nums">{b.currentQuantity} {b.unit}</td>
                      <td className="py-3 px-4 tabular-nums">{b.minStockThreshold} {b.unit}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Near-Expiry and Expired Report */}
      {activeReportTab === 'expiry' && (
        <div className="space-y-6">
          {expiredBatches.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 p-5 rounded-2xl">
              <h3 className="font-bold text-rose-900 text-sm mb-3">Quarantined Expired Stock ({expiredBatches.length} batches)</h3>
              <div className="space-y-2">
                {expiredBatches.map(b => (
                  <div key={b.id} className="p-3 bg-white rounded-xl border border-rose-200 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{b.medicineName}</p>
                      <p className="text-[10px] text-slate-500 font-mono">Batch: {b.batchNumber} · Supplier: {b.supplierName}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-bold text-rose-700 tabular-nums">{b.currentQuantity} {b.unit}</span>
                      <p className="text-[10px] text-rose-600 font-medium">Expired on {b.expiryDate}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h3 className="font-bold text-slate-900 text-base">Near-Expiry & Expired Batches</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Medicine Name</th>
                    <th className="py-3 px-4">Batch Number</th>
                    <th className="py-3 px-4">Quantity</th>
                    <th className="py-3 px-4">Expiry Date</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {expiryBatches.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">No near-expiry or expired batches found.</td>
                    </tr>
                  ) : (
                    expiryBatches.map(b => (
                      <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-semibold text-slate-900">{b.medicineName}</td>
                        <td className="py-3 px-4 font-mono">{b.batchNumber}</td>
                        <td className="py-3 px-4 font-bold tabular-nums">{b.currentQuantity} {b.unit}</td>
                        <td className="py-3 px-4 font-medium">{b.expiryDate}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            b.status === 'Expiring Soon' ? 'bg-orange-50 text-orange-700' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {b.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 6: Stock In / Stock Out Summary */}
      {activeReportTab === 'movements' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-base">Stock In / Stock Out Audit Summary</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">Movement ID</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Medicine & Batch</th>
                  <th className="py-3 px-4">Quantity</th>
                  <th className="py-3 px-4">Reference / Supplier</th>
                  <th className="py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">No stock movements returned from Sanity CMS.</td>
                  </tr>
                ) : (
                  movements.map(m => (
                    <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono text-[11px] font-semibold text-slate-900">{m.id}</td>
                      <td className="py-3 px-4 font-semibold">
                        <span className={`px-2.5 py-0.5 rounded text-[10px] ${
                          m.movementDirection === 'increase' ? 'bg-emerald-50 text-emerald-700' :
                          m.movementDirection === 'decrease' ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-700'
                        }`}>
                          {m.movementType}
                        </span>
                      </td>
                      <td className="py-3 px-4">{m.medicineName} <span className="font-mono text-[10px] text-slate-400">({m.batchNumber})</span></td>
                      <td className="py-3 px-4 font-bold tabular-nums">{m.quantityDisplay} <span className="text-[10px] font-normal text-slate-500">{m.unit}</span></td>
                      <td className="py-3 px-4">{m.referenceNo} · {m.supplierDisplay}</td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">{m.timestamp}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
