import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/layout/AppLayout';
import LoginPage from './pages/Auth/LoginPage';
import Dashboard from './pages/Dashboard';
import DataManagement from './pages/DataManagement';
import SettingsPage from './pages/Settings';
import GenerationLab from './pages/GenerationLab';
import TimetableViewer from './pages/TimetableViewer';
import TimetableDetailPage from './pages/TimetableDetail';
import AlgorithmComparison from './pages/AlgorithmComparison';
import ProfilePage from './pages/Profile';

function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        <Loader2 className="w-5 h-5 animate-spin mr-2 text-sky-600" />
        Loading session...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function AdminRoute({ children }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) {
    return <Navigate to="/timetables" replace />;
  }
  return children;
}

function HomeIndex() {
  const { isAdmin } = useAuth();
  return isAdmin ? <Dashboard /> : <Navigate to="/timetables" replace />;
}

function PublicLoginRoute() {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  if (loading) return null;
  if (isAuthenticated) {
    return <Navigate to={isAdmin ? '/' : '/timetables'} replace />;
  }
  return <LoginPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<PublicLoginRoute />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<HomeIndex />} />
          <Route path="data" element={<DataManagement />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="timetables" element={<TimetableViewer />} />
          <Route path="timetables/:id" element={<TimetableDetailPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route
            path="generate"
            element={
              <AdminRoute>
                <GenerationLab />
              </AdminRoute>
            }
          />
          <Route
            path="comparisons"
            element={
              <AdminRoute>
                <AlgorithmComparison />
              </AdminRoute>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
