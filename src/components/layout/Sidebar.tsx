import React from 'react';
import { 
  LayoutDashboard, 
  Truck, 
  Users, 
  Pill, 
  Boxes, 
  ArrowLeftRight, 
  BarChart3, 
  ChevronLeft, 
  ChevronRight,
  ShieldPlus
} from 'lucide-react';
import { ModuleType } from '../../types/pharmacy';

interface SidebarProps {
  currentModule: ModuleType;
  onSelectModule: (module: ModuleType) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentModule,
  onSelectModule,
  collapsed,
  onToggleCollapse
}) => {
  const menuItems: { id: ModuleType; label: string; icon: React.ReactNode; badgeCount?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'suppliers', label: 'Supplier Management', icon: <Truck className="w-5 h-5" /> },
    { id: 'employees', label: 'Employee Management', icon: <Users className="w-5 h-5" /> },
    { id: 'medicines', label: 'Medicine Catalog', icon: <Pill className="w-5 h-5" /> },
    { id: 'inventory', label: 'Inventory Batches', icon: <Boxes className="w-5 h-5" /> },
    { id: 'movements', label: 'Stock Movements', icon: <ArrowLeftRight className="w-5 h-5" /> },
    { id: 'reports', label: 'Reports & Analytics', icon: <BarChart3 className="w-5 h-5" /> }
  ];

  return (
    <aside 
      className={`relative flex flex-col bg-slate-900 text-slate-300 transition-all duration-300 ease-in-out border-r border-slate-800 select-none ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between h-16 px-4 border-b border-slate-800">
        <div className={`flex items-center gap-3 overflow-hidden ${collapsed ? 'justify-center w-full' : ''}`}>
          <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-600 text-white shrink-0 shadow-md shadow-emerald-900/30">
            <ShieldPlus className="w-6 h-6" />
          </div>
          {!collapsed && (
            <div className="flex flex-col truncate">
              <span className="font-bold text-white text-sm tracking-tight truncate">RxCare Admin</span>
              <span className="text-[10px] text-emerald-400 font-medium tracking-wide uppercase">Pharmacy System</span>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
        {!collapsed && (
          <div className="px-3 pb-2 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Main Modules
          </div>
        )}
        {menuItems.map((item) => {
          const active = currentModule === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectModule(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all group relative ${
                active 
                  ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/20' 
                  : 'hover:bg-slate-800/80 text-slate-400 hover:text-slate-200'
              } ${collapsed ? 'justify-center px-0' : ''}`}
            >
              <span className={`${active ? 'text-white' : 'text-slate-400 group-hover:text-emerald-400'} transition-colors shrink-0`}>
                {item.icon}
              </span>
              {!collapsed && (
                <span className="truncate text-left">{item.label}</span>
              )}
              {collapsed && (
                <div className="absolute left-full ml-2 px-2.5 py-1 bg-slate-800 text-white text-xs rounded-md shadow-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 whitespace-nowrap">
                  {item.label}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Footer Collapse Toggle */}
      <div className="p-3 border-t border-slate-800 flex items-center justify-between">
        {!collapsed && (
          <div className="text-xs text-slate-500 px-2 truncate">
            v1.2.0 Enterprise
          </div>
        )}
        <button
          onClick={onToggleCollapse}
          className={`flex items-center justify-center p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors ${
            collapsed ? 'w-full' : ''
          }`}
          title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  );
};
