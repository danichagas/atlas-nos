import { createContext, useContext } from 'react';
import type { AuthResponse, UserProfile } from '../../types/api.ts';

export interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  establishSession: (auth: AuthResponse) => void;
  refreshUser: () => Promise<UserProfile | null>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  }
  return ctx;
}
