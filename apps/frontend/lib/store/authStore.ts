import { create } from 'zustand';
import { HTTP_BACKEND } from '@/config';

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  photo?: string | null;
}

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  setUser: (user: AuthUser | null) => void;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
}

let hydratePromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isHydrated: false,
  setUser: (user) => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('Authorization');
    }
    set({ user, isAuthenticated: Boolean(user), isHydrated: true });
  },
  logout: async () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('Authorization');
    }
    try {
      await fetch(`${HTTP_BACKEND}/signout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Clear local session state even if network request fails
    }
    set({ user: null, isAuthenticated: false, isHydrated: true });
  },
  hydrate: async () => {
    if (get().isHydrated) return;
    if (hydratePromise) return hydratePromise;

    hydratePromise = (async () => {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('Authorization');
      }
      try {
        const res = await fetch(`${HTTP_BACKEND}/me`, {
          credentials: 'include',
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          const user = data?.user || null;
          set({ user, isAuthenticated: Boolean(user), isHydrated: true });
        } else {
          set({ user: null, isAuthenticated: false, isHydrated: true });
        }
      } catch {
        set({ user: null, isAuthenticated: false, isHydrated: true });
      } finally {
        hydratePromise = null;
      }
    })();

    return hydratePromise;
  },
}));
