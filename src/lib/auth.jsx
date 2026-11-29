import { createContext, useContext, useEffect, useState } from 'react';
import { clearToken, getToken, getMe, login as loginApi, changePassword as changePasswordApi, logout as logoutApi, updateProfile as updateProfileApi } from '@/lib/api';

const AuthContext = createContext(undefined);

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    getMe().then(user => { setProfile(user); setMustChangePassword(Boolean(user.isFirstLogin)); }).catch(() => clearToken()).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onExpired = () => { setProfile(null); setMustChangePassword(false); };
    window.addEventListener('campus-care:unauthorized', onExpired);
    return () => window.removeEventListener('campus-care:unauthorized', onExpired);
  }, []);

  async function signIn(identifier, password) {
    try { const user = await loginApi(identifier, password); setProfile(user); setMustChangePassword(Boolean(user.isFirstLogin)); return { error: null, user }; }
    catch (error) { return { error: error.message, code: error.data?.code }; }
  }

  async function updatePassword(newPassword, currentPassword = '') {
    try { const { user } = await changePasswordApi(newPassword, currentPassword); setProfile(user); setMustChangePassword(false); return { error: null }; }
    catch (error) { return { error: error.message }; }
  }

  async function saveProfile(payload) {
    try { const user = await updateProfileApi(payload); setProfile(user); return { error: null }; }
    catch (error) { return { error: error.message }; }
  }

  async function signOut() { await logoutApi(); setProfile(null); setMustChangePassword(false); }
  return <AuthContext.Provider value={{ profile, loading, mustChangePassword, signIn, signInWithUsername: signIn, updatePassword, saveProfile, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() { const ctx = useContext(AuthContext); if (!ctx) throw new Error('useAuth must be used within AuthProvider'); return ctx; }
