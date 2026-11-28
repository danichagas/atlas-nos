import { Check, Copy, HeartHandshake, KeyRound, Loader2, LogOut, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ApiError, apiRequest } from '../../lib/api.ts';
import type { CoupleResponse } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';

type OnboardingTab = 'create' | 'join';

export function OnboardingPage() {
  const { user, isAuthenticated, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<OnboardingTab>('create');
  const [coupleName, setCoupleName] = useState('');
  const [anniversaryDate, setAnniversaryDate] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [createdCouple, setCreatedCouple] = useState<CoupleResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (user.coupleId && !createdCouple) {
    return <Navigate to="/" replace />;
  }

  async function handleCreateCouple(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const payload: { name: string; anniversaryDate?: string } = {
        name: coupleName.trim(),
      };
      if (anniversaryDate) {
        payload.anniversaryDate = new Date(`${anniversaryDate}T12:00:00`).toISOString();
      }

      const created = await apiRequest<CoupleResponse>('/couples', {
        method: 'POST',
        body: payload,
      });

      await refreshUser();
      setCreatedCouple(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar o espaço do casal.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinCouple(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await apiRequest<CoupleResponse>('/couples/join', {
        method: 'POST',
        body: { inviteCode: inviteCodeInput.trim().toUpperCase() },
      });

      await refreshUser();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível validar o código informado.');
    } finally {
      setSubmitting(false);
    }
  }

  async function copyInviteCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  if (createdCouple) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] px-5 py-12">
        <section className="animate-vault-reveal w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-7 text-center shadow-2xl backdrop-blur-md">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-400/10 text-emerald-300">
            <Sparkles className="size-5" />
          </div>

          <h1 className="font-serif text-3xl font-medium text-zinc-100">{createdCouple.name}</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            O espaço de vocês está pronto. Envie este código de 6 caracteres para quem divide o mapa com você:
          </p>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950/90 p-4">
            <p className="font-mono text-3xl font-medium tracking-[0.28em] text-amber-300">
              {createdCouple.inviteCode}
            </p>
            <button
              type="button"
              onClick={() => void copyInviteCode(createdCouple.inviteCode)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            >
              {copied ? (
                <>
                  <Check className="size-3.5 text-emerald-400" />
                  Código copiado
                </>
              ) : (
                <>
                  <Copy className="size-3.5 text-zinc-400" />
                  Copiar código de convite
                </>
              )}
            </button>
          </div>

          <p className="mt-4 text-xs text-zinc-500">
            Você também poderá consultar este código no topo do mapa enquanto aguarda a conexão.
          </p>

          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="mt-6 w-full rounded-xl bg-rose-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_0_24px_rgba(251,113,133,0.22)] transition hover:bg-rose-300"
          >
            Entrar no nosso mapa
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#09090B] px-5 py-12">
      <div className="w-full max-w-[460px]">
        <div className="mb-6 flex items-center justify-between text-xs text-zinc-400">
          <span>Olá, {user.name}</span>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200"
          >
            <LogOut className="size-3.5" />
            Sair
          </button>
        </div>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-2xl backdrop-blur-md sm:p-7">
          <h1 className="font-serif text-3xl font-medium text-zinc-100">Conectem seus passos</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
            Todo Atlas é privado para duas pessoas. Inicie um novo mapa ou insira o código recebido.
          </p>

          <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-950/75 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-medium transition sm:text-sm ${
                tab === 'create' ? 'bg-zinc-800 text-zinc-100 shadow-xs' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <HeartHandshake className="size-4 text-rose-400" />
              Criar nosso Atlas
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('join');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-medium transition sm:text-sm ${
                tab === 'join' ? 'bg-zinc-800 text-zinc-100 shadow-xs' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <KeyRound className="size-4 text-amber-400" />
              Entrar com código
            </button>
          </div>

          {tab === 'create' ? (
            <form onSubmit={handleCreateCouple} className="mt-6 space-y-4">
              <div>
                <label htmlFor="couple-name" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Nome do Atlas de vocês
                </label>
                <input
                  id="couple-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={coupleName}
                  onChange={(e) => setCoupleName(e.target.value)}
                  placeholder="Ex.: Daniel & Maria"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-rose-400/70 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="couple-anniversary" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Data especial <span className="text-zinc-500">(opcional)</span>
                </label>
                <input
                  id="couple-anniversary"
                  type="date"
                  value={anniversaryDate}
                  onChange={(e) => setAnniversaryDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-rose-400/70 focus:outline-none"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_0_24px_rgba(251,113,133,0.22)] transition hover:bg-rose-300 disabled:opacity-60"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Gerar código e criar Atlas
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoinCouple} className="mt-6 space-y-4">
              <div>
                <label htmlFor="invite-code" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Código do parceiro (6 caracteres)
                </label>
                <input
                  id="invite-code"
                  type="text"
                  required
                  minLength={6}
                  maxLength={6}
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
                  placeholder="A7K9P2"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-4 py-3 text-center font-mono text-xl tracking-[0.3em] text-amber-300 uppercase placeholder:text-zinc-700 focus:border-amber-400/70 focus:outline-none"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || inviteCodeInput.length !== 6}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_0_24px_rgba(251,191,36,0.22)] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Conectar ao Atlas
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
