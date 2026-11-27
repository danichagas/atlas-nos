import { useEffect, useState } from 'react';
import { env } from './config/env.ts';

type ApiStatus = 'checking' | 'online' | 'offline';

const statusStyles: Record<ApiStatus, { label: string; dot: string }> = {
  checking: { label: 'Verificando…', dot: 'bg-amber-400 animate-pulse' },
  online: { label: 'Online', dot: 'bg-emerald-400' },
  offline: { label: 'Offline', dot: 'bg-rose-500' },
};

function useApiStatus(): ApiStatus {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${env.apiUrl}/health`, { signal: controller.signal })
      .then((response) => setStatus(response.ok ? 'online' : 'offline'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('offline');
      });
    return () => controller.abort();
  }, []);

  return status;
}

export default function App() {
  const apiStatus = useApiStatus();
  const { label, dot } = statusStyles[apiStatus];

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-8 shadow-xl">
        <h1 className="text-3xl font-bold tracking-tight">Atlas NOS</h1>
        <p className="mt-2 text-sm text-slate-400">Estrutura inicial do monorepo — pronto para desenvolvimento.</p>

        <dl className="mt-8 space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">API</dt>
            <dd className="flex items-center gap-2 font-medium">
              <span className={`size-2.5 rounded-full ${dot}`} aria-hidden />
              {label}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-slate-400">Endpoint</dt>
            <dd className="truncate font-mono text-xs text-slate-300">{env.apiUrl}</dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
