import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  User,
  Pin,
  PinOff,
  Eye,
  Trash2,
  Edit3,
  Check,
  X,
  Calendar,
  Building2,
  GraduationCap,
  Mail,
  Shield,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  Lock
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function ProfilePage() {
  const { user, isAdmin, updateUserLocal } = useAuth();
  const navigate = useNavigate();

  const [timetables, setTimetables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Edit Profile state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    department: user?.department || '',
    institution: user?.institution || 'NIT Delhi',
    currentPassword: '',
    newPassword: ''
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Inline rename state
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');

  const fetchTimetables = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/timetables/my');
      setTimetables(res.data.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message || 'Failed to load saved timetables');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimetables();
  }, []);

  const handleTogglePin = async (item) => {
    try {
      const res = await axios.patch(`/api/timetables/my/${item._id}/pin`, {
        isPinned: !item.isPinned
      });
      const updated = res.data.data;
      setTimetables(prev => prev.map(t => t._id === item._id ? updated : t));
      setFeedback(updated.isPinned ? `Pinned "${updated.title}" to your profile.` : `Unpinned "${updated.title}".`);
      setTimeout(() => setFeedback(null), 3000);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  const handleDelete = async (item) => {
    try {
      await axios.delete(`/api/timetables/my/${item._id}`);
      setTimetables(prev => prev.filter(t => t._id !== item._id));
      setFeedback(`Deleted "${item.title}".`);
      setTimeout(() => setFeedback(null), 3000);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  const handleSaveRename = async (id) => {
    if (!renameText.trim()) return;
    try {
      const res = await axios.patch(`/api/timetables/my/${id}`, { title: renameText.trim() });
      const updated = res.data.data;
      setTimetables(prev => prev.map(t => t._id === id ? updated : t));
      setRenamingId(null);
      setRenameText('');
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    try {
      const payload = {
        name: profileForm.name,
        department: profileForm.department,
        institution: profileForm.institution
      };
      if (profileForm.newPassword) {
        payload.currentPassword = profileForm.currentPassword;
        payload.newPassword = profileForm.newPassword;
      }
      const res = await axios.put('/api/auth/profile', payload);
      if (res.data.data?.user) {
        updateUserLocal(res.data.data.user);
      }
      setEditingProfile(false);
      setProfileForm(prev => ({ ...prev, currentPassword: '', newPassword: '' }));
      setFeedback('Profile updated successfully.');
      setTimeout(() => setFeedback(null), 3000);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const pinnedList = timetables.filter(t => t.isPinned);
  const recentList = timetables.filter(t => !t.isPinned);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">My Profile & Pinned Timetables</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage your account details and access your pinned schedules anytime.
          </p>
        </div>
        <button
          onClick={() => navigate('/timetables')}
          className="inline-flex items-center space-x-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Generate New Timetable</span>
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-medium">{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="font-bold ml-3">✕</button>
        </div>
      )}

      {/* User Info Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center font-extrabold text-xl">
              {(user?.name || 'U').charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-lg font-bold text-slate-900">{user?.name}</h3>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  isAdmin ? 'bg-indigo-100 text-indigo-800' : 'bg-sky-100 text-sky-800'
                }`}>
                  {isAdmin ? 'Admin' : 'User'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                <span className="flex items-center space-x-1"><Mail className="w-3.5 h-3.5" /><span>{user?.email}</span></span>
                {user?.department && (
                  <span className="flex items-center space-x-1"><GraduationCap className="w-3.5 h-3.5" /><span>{user.department}</span></span>
                )}
                {user?.institution && (
                  <span className="flex items-center space-x-1"><Building2 className="w-3.5 h-3.5" /><span>{user.institution}</span></span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            <div className="text-center px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-lg font-extrabold text-sky-700">{pinnedList.length}</div>
              <div className="text-[10px] text-slate-500 font-semibold uppercase">Pinned</div>
            </div>
            <div className="text-center px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-lg font-extrabold text-slate-800">{timetables.length}</div>
              <div className="text-[10px] text-slate-500 font-semibold uppercase">Total Saved</div>
            </div>
            <button
              onClick={() => {
                setProfileForm({
                  name: user?.name || '',
                  department: user?.department || '',
                  institution: user?.institution || 'NIT Delhi',
                  currentPassword: '',
                  newPassword: ''
                });
                setEditingProfile(!editingProfile);
              }}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl border border-slate-200 transition cursor-pointer flex items-center space-x-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
          </div>
        </div>

        {editingProfile && (
          <form onSubmit={handleSaveProfile} className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input
                type="text"
                value={profileForm.department}
                onChange={(e) => setProfileForm({ ...profileForm, department: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Institution</label>
              <input
                type="text"
                value={profileForm.institution}
                onChange={(e) => setProfileForm({ ...profileForm, institution: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password (only to change password)</label>
              <input
                type="password"
                value={profileForm.currentPassword}
                onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                placeholder="Optional"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
              <input
                type="password"
                minLength={6}
                value={profileForm.newPassword}
                onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-end space-x-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="px-3 py-2 bg-slate-100 text-slate-600 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Pinned Timetables Section */}
      <div className="space-y-3">
        <div className="flex items-center space-x-2">
          <Pin className="w-4 h-4 text-sky-600" />
          <h3 className="text-base font-bold text-slate-900">Pinned Timetables ({pinnedList.length})</h3>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-400 text-xs flex items-center justify-center">
            <RefreshCw className="w-4 h-4 animate-spin mr-2" /> Loading your timetables...
          </div>
        ) : pinnedList.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center">
            <Pin className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-slate-700">No Pinned Timetables Yet</h4>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              Generate a timetable in the Timetable Studio and click "Pin to Profile" to keep it saved here permanently.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pinnedList.map((item) => (
              <div key={item._id} className="bg-white border border-sky-200 rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    {renamingId === item._id ? (
                      <div className="flex items-center space-x-1 flex-1">
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs border border-sky-400 rounded"
                          autoFocus
                        />
                        <button onClick={() => handleSaveRename(item._id)} className="p-1 text-emerald-600 hover:bg-emerald-50 rounded">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setRenamingId(null)} className="p-1 text-slate-400 hover:bg-slate-100 rounded">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <h4 className="text-sm font-bold text-slate-900 leading-snug">{item.title}</h4>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-700 shrink-0 flex items-center space-x-1">
                      <Pin className="w-2.5 h-2.5" />
                      <span>Pinned</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                    <span className="bg-slate-100 px-2 py-0.5 rounded font-medium">
                      {item.summary?.totalSections || 0} Sections
                    </span>
                    <span className="bg-slate-100 px-2 py-0.5 rounded font-medium">
                      {item.summary?.scheduledCount || 0} / {item.summary?.totalSessions || 0} Sessions
                    </span>
                    <span className={`px-2 py-0.5 rounded font-semibold ${
                      item.validationStatus === 'VALID_COMPLETE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}>
                      {item.validationStatus === 'VALID_COMPLETE' ? 'Complete • 0 Clashes' : item.validationStatus}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-400 flex items-center space-x-1">
                    <Calendar className="w-3 h-3" />
                    <span>Pinned {new Date(item.pinnedAt || item.createdAt).toLocaleString()}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => navigate(`/timetables/${item._id}`)}
                    className="flex-1 flex items-center justify-center space-x-1.5 px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Timetable</span>
                  </button>
                  <button
                    onClick={() => { setRenamingId(item._id); setRenameText(item.title); }}
                    title="Rename"
                    className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleTogglePin(item)}
                    title="Unpin from profile"
                    className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg border border-slate-200 cursor-pointer"
                  >
                    <PinOff className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(item)}
                    title="Delete"
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Unpinned Recent Timetables Section */}
      {recentList.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-700">Recent Generated Timetables ({recentList.length})</h3>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden shadow-xs">
            {recentList.map((item) => (
              <div key={item._id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                <div>
                  <div className="text-xs font-bold text-slate-900">{item.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {item.summary?.totalSections || 0} sections &bull; {item.summary?.scheduledCount || 0} sessions scheduled &bull; {new Date(item.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => navigate(`/timetables/${item._id}`)}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer flex items-center space-x-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Timetable</span>
                  </button>
                  <button
                    onClick={() => handleTogglePin(item)}
                    className="px-2.5 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-semibold rounded-lg cursor-pointer flex items-center space-x-1"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>Pin</span>
                  </button>
                  <button
                    onClick={() => handleDelete(item)}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
