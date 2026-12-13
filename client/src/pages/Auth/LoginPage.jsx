import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Lock,
  Mail,
  User,
  Building2,
  GraduationCap,
  LogIn,
  UserPlus,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Pin,
  Shield,
  Globe,
  X,
  Check
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getApiBaseUrl, setApiBaseUrl } from '../../config/api';

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    department: '',
    institution: 'NIT Delhi'
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Backend API config modal (for Vercel deployments)
  const [showApiModal, setShowApiModal] = useState(false);
  const [apiInput, setApiInput] = useState(getApiBaseUrl());
  const [apiSaved, setApiSaved] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      let loggedUser;
      if (mode === 'login') {
        loggedUser = await login(form.email, form.password);
      } else {
        loggedUser = await register(form);
      }
      navigate(loggedUser?.role === 'admin' ? '/' : '/timetables', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveApi = (e) => {
    e.preventDefault();
    setApiBaseUrl(apiInput);
    setApiSaved(true);
    setTimeout(() => {
      setApiSaved(false);
      setShowApiModal(false);
      window.location.reload();
    }, 500);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Product Overview */}
        <div className="lg:col-span-6 space-y-6">
          <div className="flex items-center space-x-3">
            <div className="bg-sky-600 p-2.5 rounded-xl text-white shadow-sm">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">SmartSched</h1>
              <p className="text-xs font-medium text-slate-500">Smart College Timetable Generator &bull; NIT Delhi</p>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-3xl font-extrabold text-slate-900 leading-tight">
              Automated, conflict-free timetables in seconds.
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Enter your sections, faculty availability, rooms, and subjects. SmartSched automatically computes the cleanest, conflict-free weekly schedule and lets you pin it to your profile for anytime access.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex items-start space-x-3 bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">Instant Best Timetable Generation</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Input your college or department data and get the highest-quality, zero-clash schedule automatically.
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3 bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
              <Pin className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">Pin Timetables to Your Profile</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Save generated schedules to your personal profile, view them by section, teacher, or room, and export to PDF/CSV anytime.
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3 bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
              <Shield className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">Role-Based User & Admin Portals</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Students and coordinators get a clean scheduling workspace; Administrators get full engine diagnostics and benchmark comparisons.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setApiInput(getApiBaseUrl());
              setShowApiModal(true);
            }}
            className="inline-flex items-center space-x-1.5 text-[11px] text-slate-500 hover:text-sky-700 font-mono bg-white border border-slate-200 px-3 py-1.5 rounded-lg transition cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-sky-600" />
            <span>API: {getApiBaseUrl().replace(/^https?:\/\//, '')}</span>
          </button>
        </div>

        {/* Right: Auth Card */}
        <div className="lg:col-span-6">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            {/* Tabs */}
            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); }}
                className={`py-3.5 text-xs font-bold flex items-center justify-center space-x-2 border-b-2 transition cursor-pointer ${
                  mode === 'login'
                    ? 'border-sky-600 text-sky-700 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In (User / Admin)</span>
              </button>
              <button
                type="button"
                onClick={() => { setMode('register'); setError(null); }}
                className={`py-3.5 text-xs font-bold flex items-center justify-center space-x-2 border-b-2 transition cursor-pointer ${
                  mode === 'register'
                    ? 'border-sky-600 text-sky-700 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                <span>Create User Account</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {mode === 'login' ? 'Welcome back' : 'Create your SmartSched account'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {mode === 'login'
                    ? 'Sign in with your user or administrator credentials.'
                    : 'Register to create your personal scheduling workspace and pin timetables.'}
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="e.g. Sashank"
                      className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="name@college.edu"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              {mode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Department (Optional)</label>
                    <div className="relative">
                      <GraduationCap className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={form.department}
                        onChange={(e) => setForm({ ...form, department: e.target.value })}
                        placeholder="e.g. CSE"
                        className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Institution</label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={form.institution}
                        onChange={(e) => setForm({ ...form, institution: e.target.value })}
                        placeholder="NIT Delhi"
                        className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-700 disabled:bg-slate-400 text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center space-x-2 transition cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{mode === 'login' ? 'Signing in...' : 'Creating account...'}</span>
                  </>
                ) : (
                  <>
                    {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                    <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Backend API URL Modal */}
      {showApiModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center space-x-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <h3 className="text-sm font-bold text-slate-900">Backend API Configuration</h3>
              </div>
              <button onClick={() => setShowApiModal(false)} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveApi} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Backend Server URL</label>
                <input
                  type="text"
                  value={apiInput}
                  onChange={(e) => setApiInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <div className="flex items-center space-x-2 mt-2">
                  <button
                    type="button"
                    onClick={() => setApiInput('http://localhost:3001')}
                    className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-slate-100 text-slate-700 border border-slate-200"
                  >
                    localhost:3001
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiInput('https://smartschd-server.vercel.app')}
                    className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-sky-50 text-sky-700 border border-sky-200"
                  >
                    Vercel Backend
                  </button>
                </div>
              </div>
              <div className="flex justify-end space-x-2">
                <button type="button" onClick={() => setShowApiModal(false)} className="px-3 py-1.5 text-xs text-slate-600 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 text-xs font-bold text-white bg-sky-600 rounded-lg flex items-center space-x-1">
                  {apiSaved ? <Check className="w-3.5 h-3.5" /> : null}
                  <span>{apiSaved ? 'Saved' : 'Save & Apply'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
