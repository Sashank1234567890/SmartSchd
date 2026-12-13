import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Database,
  Calendar,
  Cpu,
  Table,
  BarChart3,
  ShieldCheck,
  UserCircle,
  LogOut,
  Pin,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const ADMIN_NAV_ITEMS = [
  { to: '/', label: 'Admin Dashboard', icon: LayoutDashboard, exact: true },
  { to: '/data', label: 'Data Management', icon: Database },
  { to: '/settings', label: 'Calendar & Settings', icon: Calendar },
  { to: '/generate', label: 'Generation Lab', icon: Cpu },
  { to: '/timetables', label: 'Timetable Viewer', icon: Table },
  { to: '/comparisons', label: 'Algorithm Comparison', icon: BarChart3 },
  { to: '/profile', label: 'My Profile', icon: UserCircle }
];

const USER_NAV_ITEMS = [
  { to: '/timetables', label: 'Generate Timetable', icon: Sparkles },
  { to: '/data', label: 'My Data', icon: Database },
  { to: '/settings', label: 'Schedule Timings', icon: Calendar },
  { to: '/profile', label: 'Profile & Pinned', icon: Pin }
];

export default function AppLayout() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const navItems = isAdmin ? ADMIN_NAV_ITEMS : USER_NAV_ITEMS;

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-white border-r border-slate-200 flex flex-col shrink-0">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <div className="bg-sky-600 p-2 rounded-lg text-white shadow-xs">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 tracking-tight leading-tight">SmartSched</h1>
              <p className="text-[10px] text-slate-500 font-medium">
                {isAdmin ? 'Admin Console' : 'Timetable Portal'}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition ${
                    isActive
                      ? 'bg-sky-50 text-sky-700 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
              >
                <div className="flex items-center space-x-2.5">
                  <Icon className="w-4 h-4 text-slate-500" />
                  <span>{item.label}</span>
                </div>
              </NavLink>
            );
          })}
        </nav>

        {/* User Account & Status */}
        <div className="p-3 border-t border-slate-200 bg-slate-50/50 space-y-2.5">
          {user && (
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center space-x-1.5">
                  <span className="text-xs font-bold text-slate-900 truncate">{user.name}</span>
                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase shrink-0 ${
                    isAdmin ? 'bg-indigo-100 text-indigo-800' : 'bg-sky-100 text-sky-800'
                  }`}>
                    {user.role}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 truncate">{user.email}</p>
              </div>
              <button
                onClick={handleLogout}
                title="Sign Out"
                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}

          {isAdmin && (
            <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
              <div className="flex items-center space-x-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="font-medium">System Ready</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
        <footer className="border-t border-slate-200 py-3 px-6 text-center text-xs text-slate-400 bg-white">
          SmartSched &bull; Smart College Timetable Generator
        </footer>
      </div>
    </div>
  );
}
