import React, { createContext, useState, useCallback, useContext, ReactNode, useEffect } from 'react';

const AUTH_USER_COOKIE = 'spm_user';
const AUTH_TOKEN_COOKIE = 'spm_token';
const SSO_INTROSPECT_URL = 'https://apps.surbhi.net/api/auth/sso/introspect';

function clearCookie(name: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  document.cookie = `${name}=; Path=/; Domain=.surbhi.net; Max-Age=0; SameSite=Lax${secure}`;
}

function clearAuthState() {
  localStorage.removeItem('user');
  localStorage.removeItem('token');
  clearCookie(AUTH_USER_COOKIE);
  clearCookie(AUTH_TOKEN_COOKIE);
}

function getCookie(name: string): string | null {
  const cookie = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  if (!cookie) return null;
  return decodeURIComponent(cookie.split('=').slice(1).join('='));
}

function isJwtExpired(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1]));
    const exp = Number(payload?.exp || 0);
    if (!exp) return false;
    return Date.now() >= exp * 1000;
  } catch {
    return true;
  }
}

function bootstrapUser(): User | null {
  const cookieUser = getCookie(AUTH_USER_COOKIE);
  const cookieToken = getCookie(AUTH_TOKEN_COOKIE);
  if (!cookieUser || !cookieToken) return null;
  if (isJwtExpired(cookieToken)) return null;
  try {
    const user = JSON.parse(cookieUser) as User;
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('token', cookieToken);
    return user;
  } catch {
    return null;
  }
}

export interface UserPermissions {
  can_view_products: boolean;
  can_view_tasks: boolean;
  can_view_emd: boolean;
  can_view_insurance?: boolean;
  can_view_letters?: boolean;
  can_create_letters?: boolean;
  can_delete_letters?: boolean;
  is_authorized_signatory?: boolean;
  is_admin: boolean;
  [key: string]: boolean | undefined;
}

export interface User {
  id: string;
  email: string;
  name: string;
  permissions?: UserPermissions;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (user: User, token: string) => void;
  logout: () => void;
  setUser: (user: User | null) => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => bootstrapUser());
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const verify = async () => {
      const token = getCookie(AUTH_TOKEN_COOKIE);
      if (!token || isJwtExpired(token)) {
        clearAuthState();
        if (!cancelled) { setUser(null); setIsLoading(false); }
        return;
      }
      try {
        const res = await fetch(SSO_INTROSPECT_URL, {
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.active !== true) {
          clearAuthState();
          if (!cancelled) { setUser(null); setIsLoading(false); }
          return;
        }
        // Session is valid. Ensure user state is set — bootstrapUser() may have
        // returned null if the spm_user cookie was absent (e.g. cleared by browser)
        // while spm_token was still present. In that case, build the user from
        // the introspect payload so the app doesn't stay stuck on "Login Required".
        if (!cancelled) {
          const fromCookie = bootstrapUser();
          if (!fromCookie && data?.user) {
            const introspectUser: User = {
              id: String(data.user.id || ''),
              email: String(data.user.email || ''),
              name: String(data.user.name || data.user.email || ''),
            };
            setUser(introspectUser);
            localStorage.setItem('user', JSON.stringify(introspectUser));
          }
        }
      } catch {
        // Network error - trust cookie
        if (!cancelled) {
          const u = bootstrapUser();
          setUser(u);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    verify();
    return () => { cancelled = true; };
  }, []);

  const login = useCallback((newUser: User, token: string) => {
    localStorage.setItem('user', JSON.stringify(newUser));
    localStorage.setItem('token', token);
    setUser(newUser);
  }, []);

  const logout = useCallback(() => {
    clearAuthState();
    // Clear MSAL cache so next login asks for credentials
    Object.keys(localStorage).filter(
      (k) => k.startsWith('msal.') || k.includes('msal') || k.includes('authority')
    ).forEach((k) => localStorage.removeItem(k));
    // Clear spm cookies
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `spm_token=; Path=/; Domain=.surbhi.net; Max-Age=0; SameSite=Lax${secure}`;
    document.cookie = `spm_user=; Path=/; Domain=.surbhi.net; Max-Age=0; SameSite=Lax${secure}`;
    document.cookie = `spm_just_logged_out=1; Path=/; Domain=.surbhi.net; Max-Age=300; SameSite=Lax${secure}`;
    setUser(null);
    window.location.href = `https://apps.surbhi.net/login?logged_out=1`;
  }, []);

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user,
      isLoading,
      login,
      logout,
      setUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
