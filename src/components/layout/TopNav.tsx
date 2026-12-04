import React, { useState } from 'react';
import { 
  Search, 
  Bell, 
  AlertTriangle, 
  Info, 
  Menu,
  ShieldCheck,
  LogOut,
  Loader2
} from 'lucide-react';
import { SystemNotification, ModuleType } from '../../types/pharmacy';
import { AuthenticatedAdminUser } from '../auth/AdminLoginScreen';

interface TopNavProps {
  notifications: SystemNotification[];
  onMarkNotificationRead: (id: string) => void;
  onSelectModule: (module: ModuleType) => void;
  onToggleMobileSidebar: () => void;
  activeModuleTitle: string;
  adminUser: AuthenticatedAdminUser;
  onSignOut: () => Promise<void>;
  signOutBusy?: boolean;
  signOutError?: string | null;
}

export const TopNav: React.FC<TopNavProps> = ({
  notifications,
  onMarkNotificationRead,
  onSelectModule,
  onToggleMobileSidebar,
  activeModuleTitle,
  adminUser,
  onSignOut,
  signOutBusy = false,
  signOutError = null,
}) => {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const unreadCount = notifications.filter(n => !n.read).length;

  const displayName = adminUser.name || 'Pharmacist / Admin';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('') || 'PA';

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 shadow-xs">
      {/* Left: Mobile Toggle & Breadcrumb Title */}
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        <button
          onClick={onToggleMobileSidebar}
          className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
          title="Toggle Navigation"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">{activeModuleTitle}</h1>
          <p className="text-xs text-slate-500 hidden sm:block">Single-Pharmacy Operations & Inventory Control</p>
        </div>
      </div>

      {/* Right: Search, Notifications, Profile */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Search Bar */}
        <div className="relative hidden md:block w-56 lg:w-72">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 pointer-events-none">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search medicines, batches..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all"
          />
        </div>

        {/* Notification Bell */}
        <div className="relative">
          <button
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowProfileMenu(false);
            }}
            className="relative p-2.5 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            title="Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold text-white bg-rose-600 rounded-full shadow-xs">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-slate-200 py-3 z-50 animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center justify-between px-4 pb-2 border-b border-slate-100">
                <span className="font-semibold text-slate-900 text-sm">System Alerts & Notifications</span>
                <span className="text-xs font-medium text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                  {unreadCount} unread
                </span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 text-xs">No notifications right now</div>
                ) : (
                  notifications.map((n) => (
                    <div 
                      key={n.id} 
                      onClick={() => {
                        onMarkNotificationRead(n.id);
                        if (n.linkModule) onSelectModule(n.linkModule);
                        setShowNotifications(false);
                      }}
                      className={`p-3.5 hover:bg-slate-50 transition-colors cursor-pointer flex gap-3 ${n.read ? 'opacity-70' : 'bg-emerald-50/40'}`}
                    >
                      <div className="shrink-0 mt-0.5">
                        {n.type === 'alert' && <AlertTriangle className="w-4 h-4 text-rose-600" />}
                        {n.type === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                        {n.type === 'info' && <Info className="w-4 h-4 text-sky-500" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <p className="text-xs font-semibold text-slate-900 truncate">{n.title}</p>
                          <span className="text-[10px] text-slate-400">{n.timestamp}</span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Admin Profile Menu */}
        <div className="relative">
          <button
            onClick={() => {
              setShowProfileMenu(!showProfileMenu);
              setShowNotifications(false);
            }}
            className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-slate-100 transition-colors"
            title="Administrator Account"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm shadow-sm">
              {initials}
            </div>
            <div className="hidden lg:block text-left max-w-[160px]">
              <p className="text-xs font-semibold text-slate-900 truncate">{displayName}</p>
              <p className="text-[10px] text-emerald-600 font-medium truncate">Pharmacist / Admin</p>
            </div>
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 py-2 z-50 animate-in fade-in slide-in-from-top-2">
              <div className="px-4 py-2.5 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-900 truncate">{displayName}</p>
                <p className="text-[11px] text-slate-500 truncate">{adminUser.email}</p>
                <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                  <ShieldCheck className="w-3 h-3" /> Pharmacist / Admin
                </span>
              </div>

              {signOutError && (
                <div className="mx-3 my-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 break-words">
                  {signOutError}
                </div>
              )}

              <div className="py-1">
                <button 
                  onClick={async () => {
                    await onSignOut();
                    setShowProfileMenu(false);
                  }}
                  disabled={signOutBusy}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors font-medium cursor-pointer"
                >
                  {signOutBusy ? <Loader2 className="w-4 h-4 animate-spin text-slate-500" /> : <LogOut className="w-4 h-4 text-slate-500" />}
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
