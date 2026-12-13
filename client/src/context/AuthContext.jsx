import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import '../config/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('smartsched_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('smartsched_token'));
  // Only block rendering if a token exists without a cached user profile
  const [loading, setLoading] = useState(() => {
    const t = localStorage.getItem('smartsched_token');
    const u = localStorage.getItem('smartsched_user');
    return Boolean(t && !u);
  });

  const clearAuth = useCallback(() => {
    localStorage.removeItem('smartsched_token');
    localStorage.removeItem('smartsched_user');
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const currentToken = localStorage.getItem('smartsched_token');
    if (!currentToken) {
      setLoading(false);
      return null;
    }
    try {
      const res = await axios.get('/api/auth/me');
      const fetchedUser = res.data?.data?.user || null;
      if (fetchedUser) {
        localStorage.setItem('smartsched_user', JSON.stringify(fetchedUser));
        setUser(fetchedUser);
      } else {
        clearAuth();
      }
      return fetchedUser;
    } catch {
      clearAuth();
      return null;
    } finally {
      setLoading(false);
    }
  }, [clearAuth]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const handleUnauth = () => clearAuth();
    window.addEventListener('smartsched:unauthorized', handleUnauth);
    return () => window.removeEventListener('smartsched:unauthorized', handleUnauth);
  }, [clearAuth]);

  const login = async (email, password) => {
    const res = await axios.post('/api/auth/login', { email, password });
    const { token: newToken, user: loggedInUser } = res.data.data;
    localStorage.setItem('smartsched_token', newToken);
    localStorage.setItem('smartsched_user', JSON.stringify(loggedInUser));
    setToken(newToken);
    setUser(loggedInUser);
    return loggedInUser;
  };

  const register = async (payload) => {
    const res = await axios.post('/api/auth/register', payload);
    const { token: newToken, user: createdUser } = res.data.data;
    localStorage.setItem('smartsched_token', newToken);
    localStorage.setItem('smartsched_user', JSON.stringify(createdUser));
    setToken(newToken);
    setUser(createdUser);
    return createdUser;
  };

  const updateUserLocal = (updatedUser) => {
    localStorage.setItem('smartsched_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const logout = () => {
    clearAuth();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(token && user),
        isAdmin: user?.role === 'admin',
        login,
        register,
        logout,
        refreshUser,
        updateUserLocal
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
