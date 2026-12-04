import React, { useSyncExternalStore } from 'react';
import { 
  Truck, 
  Users, 
  Pill, 
  Boxes, 
  AlertTriangle, 
  Clock, 
  TrendingUp, 
  ArrowRight,
  ShieldCheck,
  DollarSign,
  ShieldAlert
} from 'lucide-react';
import { DashboardStats, MedicineBatchItem, StockMovement, ModuleType } from '../../types/pharmacy';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid
} from 'recharts';

interface DashboardModuleProps {
  stats: DashboardStats;
  batches: MedicineBatchItem[];
  movements: StockMovement[];
  onNavigate: (module: ModuleType) => void;
}

const emptySubscribe = () => () => {};

export const DashboardModule: React.FC<DashboardModuleProps> = ({
  stats,
  batches,
  movements,
  onNavigate
}) => {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const activeBatches = batches.filter(
    (b) => !b.isInactive && b.status !== 'Inactive'
  );
  const lowStockBatches = activeBatches.filter(
    (b) => Boolean(b.isLowStock) || b.status === 'Low Stock'
  );
  const nearExpiryBatches = activeBatches.filter(
    (b) => Boolean(b.isExpiringSoon) || b.status === 'Expiring Soon'
  );
  const expiredBatches = activeBatches.filter(
    (b) => Boolean(b.isExpired) || b.status === 'Expired'
  );
  const usableBatches = activeBatches.filter(
    (b) => !b.isExpired && b.status !== 'Expired'
  );

  // Chart data for usable stock categories (excludes expired and inactive batches)
  const categoryData = [
    { name: 'Analgesics', count: usableBatches.filter(b => b.category === 'Analgesics').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { name: 'Antibiotics', count: usableBatches.filter(b => b.category === 'Antibiotics').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { name: 'Cardiovascular', count: usableBatches.filter(b => b.category === 'Cardiovascular').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { name: 'Diabetes', count: usableBatches.filter(b => b.category === 'Diabetes').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { name: 'Respiratory', count: usableBatches.filter(b => b.category === 'Respiratory').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
    { name: 'Gastro', count: usableBatches.filter(b => b.category === 'Gastrointestinal').reduce((acc, b) => acc + Number(b.currentQuantity || 0), 0) },
  ];

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 bottom-0 opacity-10 translate-x-8 translate-y-8 pointer-events-none">
          <Pill className="w-64 h-64 text-emerald-400" />
        </div>
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-semibold mb-3">
            <ShieldCheck className="w-4 h-4" /> Pharmacy Operations Console
          </div>
          <h2 className="text-2xl font-bold tracking-tight mb-2">RxCare Pharmacy Management</h2>
          <p className="text-slate-300 text-sm leading-relaxed mb-4">
            Monitor inventory levels, supervise suppliers, track staff shifts, and audit pharmaceutical movements in real time.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => onNavigate('inventory')}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors flex items-center gap-2"
            >
              <Boxes className="w-4 h-4" /> Manage Inventory Batches
            </button>
            <button
              onClick={() => onNavigate('movements')}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center gap-2"
            >
              <ArrowRight className="w-4 h-4" /> Record Stock Movement
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Suppliers */}
        <div 
          onClick={() => onNavigate('suppliers')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Suppliers</span>
            <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center group-hover:bg-sky-600 group-hover:text-white transition-colors">
              <Truck className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{stats.totalSuppliers}</span>
            <span className="text-xs text-emerald-600 font-medium">Active Partners</span>
          </div>
        </div>

        {/* Card 2: Total Employees */}
        <div 
          onClick={() => onNavigate('employees')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Pharmacy Staff</span>
            <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center group-hover:bg-violet-600 group-hover:text-white transition-colors">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{stats.totalEmployees}</span>
            <span className="text-xs text-slate-500 font-medium">On Duty / Active</span>
          </div>
        </div>

        {/* Card 3: Total Medicines & Current Stock */}
        <div 
          onClick={() => onNavigate('medicines')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Catalog & Stock</span>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <Pill className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{stats.totalMedicines} <span className="text-xs text-slate-400 font-normal">items</span></span>
            <span className="text-xs font-semibold text-emerald-600 tabular-nums">{Number(stats.totalInventoryStock || 0)} units</span>
          </div>
        </div>

        {/* Card 4: Inventory Valuation (LKR) */}
        <div 
          onClick={() => onNavigate('reports')}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Inventory Valuation</span>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xl font-bold text-slate-900 tabular-nums">Rs. {Number(stats.totalInventoryValueLKR || 0).toFixed(2)}</span>
            <span className="text-xs text-slate-500 font-medium">Total Cost</span>
          </div>
        </div>
      </div>

      {/* Critical Attention Strip (Low Stock, Near Expiry, Expired) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Expired Stock */}
        <div className="bg-white rounded-2xl border border-rose-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm">Expired Quarantined</h3>
            </div>
            <button 
              onClick={() => onNavigate('medicines')}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1"
            >
              View All ({expiredBatches.length}) <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5">
            {expiredBatches.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No expired stock detected.</p>
            ) : (
              expiredBatches.slice(0, 2).map(b => (
                <div key={b.id} className="flex items-center justify-between p-3 rounded-xl bg-rose-50 border border-rose-100">
                  <div>
                    <p className="text-xs font-bold text-slate-900">{b.medicineName}</p>
                    <p className="text-[11px] text-slate-500">Batch: {b.batchNumber}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200 text-rose-900">
                    Expired: {b.expiryDate}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Low Stock Medicines */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm">Low Stock Medicines</h3>
            </div>
            <button 
              onClick={() => onNavigate('medicines')}
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
            >
              View All ({lowStockBatches.length}) <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5">
            {lowStockBatches.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">All stock levels are nominal.</p>
            ) : (
              lowStockBatches.slice(0, 2).map(b => (
                <div key={b.id} className="flex items-center justify-between p-3 rounded-xl bg-amber-50/60 border border-amber-100">
                  <div>
                    <p className="text-xs font-bold text-slate-900">{b.medicineName}</p>
                    <p className="text-[11px] text-slate-500">Batch: {b.batchNumber}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 tabular-nums">
                    {b.currentQuantity} {b.unit}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Near Expiry Medicines */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm">Near-Expiry Warnings</h3>
            </div>
            <button 
              onClick={() => onNavigate('medicines')}
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
            >
              View All ({nearExpiryBatches.length}) <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2.5">
            {nearExpiryBatches.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No batches expiring soon.</p>
            ) : (
              nearExpiryBatches.slice(0, 2).map(b => (
                <div key={b.id} className="flex items-center justify-between p-3 rounded-xl bg-orange-50/60 border border-orange-100">
                  <div>
                    <p className="text-xs font-bold text-slate-900">{b.medicineName}</p>
                    <p className="text-[11px] text-slate-500">Batch: {b.batchNumber}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-800 tabular-nums">
                    Exp: {b.expiryDate}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Analytics & Stock Movements Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Stock Categories Bar Chart */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="font-bold text-slate-900 text-base">Inventory Distribution by Category</h3>
              <p className="text-xs text-slate-500">Total units across major pharmaceutical categories</p>
            </div>
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="h-72 w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={12} tickLine={false} />
                  <YAxis stroke="#64748b" fontSize={12} tickLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', color: '#fff', border: 'none', fontSize: '12px' }}
                  />
                  <Bar dataKey="count" fill="#059669" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-slate-50 animate-pulse" />
            )}
          </div>
        </div>

        {/* Recent Stock Movements Feed */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-slate-900 text-base">Recent Stock Movements</h3>
            <button 
              onClick={() => onNavigate('movements')}
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
            >
              View Audit Trail
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto max-h-72">
            {movements.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No stock movements recorded yet.</p>
            ) : (
              movements.slice(0, 5).map(m => (
                <div key={m.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-start gap-3">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-bold text-xs ${
                    m.movementDirection === 'increase' ? 'bg-emerald-100 text-emerald-700' :
                    m.movementDirection === 'decrease' ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    {m.movementDirection === 'increase' ? '+' : m.movementDirection === 'decrease' ? '\u2212' : '?'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 truncate">{m.medicineName}</p>
                      <span className="text-[11px] font-bold text-slate-900 tabular-nums shrink-0">{m.quantityDisplay} {m.unit}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">{m.movementType} · Ref: {m.referenceNo}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 truncate">{m.timestamp}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
