import { Compass, Eye, EyeOff, Loader2, Lock, Sparkles } from 'lucide-react';
import { type FormEvent, type MouseEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ApiError, apiRequest } from '../../lib/api.ts';
import type { AuthResponse } from '../../types/api.ts';
import { useAuth } from './auth-context.ts';

type AuthMode = 'login' | 'register';

export function AuthPage() {
  const { user, isAuthenticated, establishSession } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Interação tátil sutil do astrolábio cartográfico (sem loop de animação em repouso)
  const [reticle, setReticle] = useState({ x: 0.52, y: 0.44 });

  if (isAuthenticated && user) {
    return <Navigate to={user.coupleId ? '/' : '/onboarding'} replace />;
  }

  function handleStagePointerMove(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    setReticle({ x, y });
  }

  const needleAngle = Math.round((reticle.x - 0.5) * 34 + (reticle.y - 0.5) * -22);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const trimmedNickname = nickname.trim();
      if (mode === 'register' && trimmedNickname.length > 0 && trimmedNickname.length < 2) {
        setError('O apelido deve ter entre 2 e 60 caracteres.');
        setSubmitting(false);
        return;
      }

      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload =
        mode === 'login'
          ? { email: email.trim(), password }
          : {
              name: name.trim(),
              ...(trimmedNickname ? { nickname: trimmedNickname } : {}),
              email: email.trim(),
              password,
            };

      const response = await apiRequest<AuthResponse>(endpoint, {
        method: 'POST',
        body: payload,
        authenticated: false,
      });

      establishSession(response);
      navigate(response.user.coupleId ? '/' : '/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível conectar ao servidor.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      onMouseMove={handleStagePointerMove}
      className="relative min-h-screen overflow-hidden bg-[#09090B] text-[#F4F4F5]"
    >
      {/* Luz atmosférica contida + textura analógica */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 24% 36%, rgba(251, 113, 133, 0.085), transparent 48%), radial-gradient(circle at 78% 72%, rgba(251, 191, 36, 0.055), transparent 46%)',
        }}
      />
      <div aria-hidden="true" className="atlas-grain pointer-events-none absolute inset-0" />

      {/* Linhas de meridiano arquitetônicas */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-30">
        <div className="absolute inset-y-0 left-[8%] w-px bg-zinc-800/60" />
        <div className="absolute inset-y-0 right-[8%] w-px bg-zinc-800/60" />
        <div className="absolute inset-x-0 top-16 h-px bg-zinc-800/50" />
        <div className="absolute inset-x-0 bottom-14 h-px bg-zinc-800/50" />
      </div>

      {/* Barra editorial de topo */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 pt-6 sm:px-10">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-rose-400">
            <Compass className="size-4" strokeWidth={1.75} />
          </span>
          <span className="font-serif text-lg tracking-tight text-zinc-100">Atlas NÓS</span>
        </div>
      </header>

      <div className="relative z-10 mx-auto grid min-h-[calc(100vh-4.5rem)] max-w-6xl grid-cols-1 items-center gap-12 px-6 py-10 sm:px-10 lg:grid-cols-12 lg:gap-16">
        {/* Coluna Esquerda: Direção Editorial + Astrolábio Interativo */}
        <section className="lg:col-span-7">
          <h1 className="max-w-[16ch] font-serif text-4xl leading-[1.06] font-normal tracking-tight text-zinc-100 sm:text-6xl">
            Todo amor desenha uma geografia própria.
          </h1>

          <p className="mt-5 max-w-[48ch] text-base leading-relaxed text-zinc-400">
            Marquem o banco da praça, a esquina da primeira conversa ou deixem uma carta trancada no mapa — visível
            apenas quando a data chegar ou quando vocês pisarem juntos no mesmo lugar.
          </p>

          {/* Instrumento Cartográfico Tátil */}
          <div className="mt-9 hidden max-w-xl items-center gap-6 rounded-2xl border border-zinc-800/80 bg-zinc-950/65 p-5 backdrop-blur-md sm:flex">
            <div className="relative flex size-28 shrink-0 items-center justify-center">
              <svg viewBox="0 0 120 120" className="size-full overflow-visible" aria-hidden="true">
                <circle cx="60" cy="60" r="54" fill="none" stroke="#27272A" strokeWidth="1" />
                <circle cx="60" cy="60" r="42" fill="none" stroke="#3F3F46" strokeWidth="0.8" strokeDasharray="3 5" />
                <path
                  d="M60 4v10M60 106v10M4 60h10M106 60h10"
                  stroke="#52525B"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <g
                  style={{
                    transform: `rotate(${needleAngle}deg)`,
                    transformOrigin: '60px 60px',
                    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <polygon points="60,18 65,60 55,60" fill="#FB7185" />
                  <polygon points="60,102 65,60 55,60" fill="#E4E4E7" fillOpacity="0.7" />
                </g>
                <circle cx="60" cy="60" r="4" fill="#09090B" stroke="#F4F4F5" strokeWidth="1.5" />
              </svg>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center gap-2.5 text-zinc-300">
                <span className="size-2 rounded-full bg-[#FB7185] shadow-[0_0_10px_rgba(251,113,133,0.8)]" />
                <span className="font-medium text-zinc-200">Memórias vivas</span>
                <span className="text-zinc-500">fotografias e relatos abertos no mapa</span>
              </div>
              <div className="flex items-center gap-2.5 text-zinc-300">
                <Lock className="size-3 text-[#FBBF24]" />
                <span className="font-medium text-zinc-200">Cofres selados</span>
                <span className="text-zinc-500">protegidos por data futura ou raio GPS real</span>
              </div>
              <div className="flex items-center gap-2.5 text-zinc-300">
                <Sparkles className="size-3 text-[#34D399]" />
                <span className="font-medium text-zinc-200">Cápsulas reveladas</span>
                <span className="text-zinc-500">cartas abertas quando o destino se cumpre</span>
              </div>
            </div>
          </div>
        </section>

        {/* Coluna Direita: Painel de Acesso */}
        <section className="w-full max-w-[420px] justify-self-center lg:col-span-5 lg:justify-self-end">
          <div className="atlas-glass rounded-2xl p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="font-serif text-2xl font-medium text-zinc-100">
                {mode === 'login' ? 'Bem-vindos de volta' : 'Começar um atlas a dois'}
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                {mode === 'login'
                  ? 'Entre para abrir o mapa compartilhado de vocês.'
                  : 'Crie sua conta individual para fundar ou entrar em um Atlas.'}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Modo de acesso"
              className="mb-6 grid grid-cols-2 rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`rounded-lg py-2 text-xs font-medium transition-all ${
                  mode === 'login'
                    ? 'bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`rounded-lg py-2 text-xs font-medium transition-all ${
                  mode === 'register'
                    ? 'bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Criar conta
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-username" className="mb-1.5 block text-xs font-medium text-zinc-300">
                      Nome de usuário
                    </label>
                    <input
                      id="auth-username"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex: João"
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-rose-400/70 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="auth-nickname" className="mb-1.5 block text-xs font-medium text-zinc-300">
                      Como seu amor te chama <span className="font-normal text-zinc-500">(opcional)</span>
                    </label>
                    <input
                      id="auth-nickname"
                      type="text"
                      minLength={2}
                      maxLength={60}
                      autoComplete="nickname"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="Ex: Amor, Vida..."
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-rose-400/70 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  E-mail
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@exemplo.com"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-rose-400/70 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    maxLength={72}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Pelo menos 8 caracteres' : 'Sua senha'}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 py-2.5 pr-10 pl-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-rose-400/70 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute inset-y-0 right-2.5 flex items-center text-zinc-500 hover:text-zinc-300"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_28px_rgba(251,113,133,0.28)] transition hover:bg-rose-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                {mode === 'login' ? 'Abrir o Atlas' : 'Criar conta e continuar'}
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
