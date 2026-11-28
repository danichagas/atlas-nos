import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { ApiError, apiRequest, getStoredToken, setStoredToken } from '../../lib/api.ts';
import type { AuthResponse, UserProfile } from '../../types/api.ts';
import { AuthContext, type AuthContextValue } from './auth-context.ts';

const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => getStoredToken());

  const { data: user = null, isLoading } = useQuery<UserProfile | null>({
    queryKey: [...AUTH_ME_QUERY_KEY, token],
    enabled: Boolean(token),
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      try {
        return await apiRequest<UserProfile>('/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setStoredToken(null);
          setToken(null);
          return null;
        }
        throw err;
      }
    },
  });

  const establishSession = useCallback(
    (auth: AuthResponse) => {
      setStoredToken(auth.accessToken);
      setToken(auth.accessToken);
      queryClient.setQueryData([...AUTH_ME_QUERY_KEY, auth.accessToken], auth.user);
    },
    [queryClient],
  );

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    const activeToken = getStoredToken();
    if (!activeToken) return null;
    const fresh = await apiRequest<UserProfile>('/auth/me');
    queryClient.setQueryData([...AUTH_ME_QUERY_KEY, activeToken], fresh);
    return fresh;
  }, [queryClient]);

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: token ? user : null,
      isLoading: Boolean(token) && isLoading,
      isAuthenticated: Boolean(token && user),
      establishSession,
      refreshUser,
      logout,
    }),
    [token, user, isLoading, establishSession, refreshUser, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
