import { Camera, Check, Compass, Copy, HeartHandshake, KeyRound, Loader2, LogOut } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ConfirmLogoutModal } from '../../components/ConfirmLogoutModal.tsx';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { ApiError, apiRequest } from '../../lib/api.ts';
import type { CoupleResponse } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';
import { ProfileModal } from '../profile/ProfileModal.tsx';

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

  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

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
    const codeChars = createdCouple.inviteCode.split('');
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#09090B] px-5 py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'radial-gradient(circle at 50% 35%, rgba(251, 191, 36, 0.09), transparent 55%)',
          }}
        />
        <div aria-hidden="true" className="atlas-grain pointer-events-none absolute inset-0" />

        <section className="atlas-glass animate-vault-reveal relative z-10 w-full max-w-[460px] rounded-2xl p-7 text-center sm:p-8">
          <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-full border border-amber-400/35 bg-amber-400/10 text-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.2)]">
            <Compass className="size-5" strokeWidth={1.7} />
          </div>

          <h1 className="font-serif text-3xl font-medium text-zinc-100">{createdCouple.name}</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Bilhete de pareamento emitido. Compartilhe esta chave única para conectar a segunda metade do Atlas:
          </p>

          <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5">
            <div className="flex justify-center gap-2">
              {codeChars.map((char, idx) => (
                <span
                  key={`${char}-${idx}`}
                  className="flex h-12 w-10 items-center justify-center rounded-xl border border-amber-400/25 bg-zinc-900/90 font-mono text-xl font-medium text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                >
                  {char}
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void copyInviteCode(createdCouple.inviteCode)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            >
              {copied ? (
                <>
                  <Check className="size-3.5 text-emerald-400" />
                  Código copiado para a área de transferência
                </>
              ) : (
                <>
                  <Copy className="size-3.5 text-zinc-400" />
                  Copiar chave de convite
                </>
              )}
            </button>
          </div>

          <p className="mt-4 text-xs text-zinc-500">
            Esta chave permanece acessível no canto superior esquerdo do mapa até o segundo membro entrar.
          </p>

          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="mt-6 w-full rounded-xl bg-rose-400 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(251,113,133,0.25)] transition hover:bg-rose-300"
          >
            Abrir nosso mapa
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#09090B] px-5 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(circle at 50% 25%, rgba(251, 113, 133, 0.075), transparent 52%)',
        }}
      />
      <div aria-hidden="true" className="atlas-grain pointer-events-none absolute inset-0" />

      <div className="relative z-10 w-full max-w-[470px]">
        <div className="mb-5 flex items-center justify-between text-xs text-zinc-400">
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            className="inline-flex items-center gap-2.5 rounded-xl px-2 py-1 text-left transition hover:bg-zinc-900/80"
          >
            <UserAvatar
              name={user.nickname?.trim() || user.name}
              title={
                user.nickname?.trim() && user.nickname.trim() !== user.name
                  ? `${user.nickname.trim()} (${user.name})`
                  : user.name
              }
              avatarUrl={user.avatarUrl}
              size="sm"
            />
            <div>
              <div className="font-medium text-zinc-200">
                {user.nickname?.trim() || user.name}
                {user.nickname?.trim() && user.nickname.trim() !== user.name && (
                  <span className="font-normal text-zinc-500"> ({user.name})</span>
                )}
              </div>
              <div className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                <Camera className="size-3" />
                Foto de perfil
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200"
          >
            <LogOut className="size-3.5" />
            Sair
          </button>
        </div>

        <section className="atlas-glass rounded-2xl p-6 sm:p-8">
          <h1 className="font-serif text-3xl font-medium text-zinc-100">Fundem o território de vocês</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Cada Atlas pertence exclusivamente a duas pessoas. Inicie um mapa inédito ou vincule-se à chave enviada pelo
            seu par.
          </p>

          <div className="mt-6 grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-medium transition sm:text-sm ${
                tab === 'create'
                  ? 'bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-zinc-400 hover:text-zinc-200'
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
                tab === 'join'
                  ? 'bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-zinc-400 hover:text-zinc-200'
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
                  Título do Atlas
                </label>
                <input
                  id="couple-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={coupleName}
                  onChange={(e) => setCoupleName(e.target.value)}
                  placeholder="Ex.: Daniel e Marcelly"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-rose-400/70 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="couple-anniversary" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Data de início / aniversário do casal <span className="text-zinc-500">(opcional)</span>
                </label>
                <input
                  id="couple-anniversary"
                  type="date"
                  value={anniversaryDate}
                  onChange={(e) => setAnniversaryDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-rose-400/70 focus:outline-none"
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
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(251,113,133,0.22)] transition hover:bg-rose-300 disabled:opacity-60"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Emitir chave e inaugurar Atlas
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoinCouple} className="mt-6 space-y-4">
              <div>
                <label htmlFor="invite-code" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Chave de 6 caracteres recebida
                </label>
                <input
                  id="invite-code"
                  type="text"
                  required
                  minLength={6}
                  maxLength={6}
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
                  placeholder="HCMRRN"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-3 text-center font-mono text-xl tracking-[0.35em] text-amber-300 uppercase placeholder:text-zinc-700 focus:border-amber-400/70 focus:outline-none"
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
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(251,191,36,0.22)] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Vincular ao Atlas
              </button>
            </form>
          )}
        </section>
      </div>

      <ProfileModal isOpen={profileModalOpen} onClose={() => setProfileModalOpen(false)} />

      <ConfirmLogoutModal
        isOpen={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={() => {
          setLogoutModalOpen(false);
          logout();
        }}
      />
    </div>
  );
}
