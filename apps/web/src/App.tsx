import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './features/auth/auth-context.ts';
import { AuthPage } from './features/auth/AuthPage.tsx';
import { AuthProvider } from './features/auth/AuthProvider.tsx';
import { OnboardingPage } from './features/couples/OnboardingPage.tsx';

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

function FullscreenLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#09090B] text-zinc-400">
      <Compass className="size-6 animate-spin text-rose-400" strokeWidth={1.6} />
      <span className="text-xs">Abrindo o Atlas…</span>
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
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
