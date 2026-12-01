import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useSyncExternalStore } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './features/auth/auth-context.ts';
import { AuthPage } from './features/auth/AuthPage.tsx';
import { AuthProvider } from './features/auth/AuthProvider.tsx';
import { OnboardingPage } from './features/couples/OnboardingPage.tsx';
import { getColdStartStatusSnapshot, subscribeColdStartStatus } from './lib/api.ts';

const AtlasMapPage = lazy(async () => {
  const mod = await import('./features/map/AtlasMapPage.tsx');
  return { default: mod.AtlasMapPage };
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function useColdStartWaiting(): boolean {
  return useSyncExternalStore(subscribeColdStartStatus, getColdStartStatusSnapshot, () => false);
}

function FullscreenLoader() {
  const isColdStarting = useColdStartWaiting();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#09090B] px-6 text-center text-zinc-400">
      <Compass className="size-6 animate-spin text-rose-400" strokeWidth={1.6} />
      <span className="text-xs text-zinc-300">Abrindo o Atlas…</span>
      {isColdStarting && (
        <p className="animate-vault-reveal max-w-xs text-[11px] leading-relaxed text-zinc-500">
          Despertando o servidor… a primeira conexão após inatividade pode levar alguns segundos.
        </p>
      )}
    </div>
  );
}

function ColdStartBanner() {
  const { isLoading } = useAuth();
  const isColdStarting = useColdStartWaiting();

  if (!isColdStarting || isLoading) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[1200] flex justify-center px-4"
    >
      <div className="atlas-glass-subtle animate-vault-reveal inline-flex items-center gap-2.5 rounded-full px-4 py-2 text-xs text-zinc-300 shadow-lg">
        <Compass className="size-3.5 shrink-0 animate-spin text-rose-400" strokeWidth={1.75} />
        <span>Despertando o servidor… a primeira resposta pode levar alguns segundos.</span>
      </div>
    </div>
  );
}

function SessionGate({ children }: { children: ReactNode }) {
  const { isLoading } = useAuth();
  if (isLoading) {
    return <FullscreenLoader />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <SessionGate>
            <Suspense fallback={<FullscreenLoader />}>
              <Routes>
                <Route path="/login" element={<AuthPage />} />
                <Route path="/onboarding" element={<OnboardingPage />} />
                <Route path="/" element={<AtlasMapPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </SessionGate>
          <ColdStartBanner />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
