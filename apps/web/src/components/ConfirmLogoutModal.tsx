import { LogOut, X } from 'lucide-react';
import { useEffect } from 'react';

interface ConfirmLogoutModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmLogoutModal({ isOpen, onCancel, onConfirm }: ConfirmLogoutModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-logout-title"
      onClick={onCancel}
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="atlas-glass animate-vault-reveal w-full max-w-sm rounded-3xl p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex size-10 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950/90 text-rose-400">
            <LogOut className="size-4" />
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fechar confirmação"
            className="rounded-xl p-1.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <h2 id="confirm-logout-title" className="mt-4 font-serif text-2xl font-medium text-zinc-100">
          Encerrar sua sessão?
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
          Você precisará entrar novamente com seu e-mail e senha na próxima vez que quiser abrir o Atlas.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
          >
            Continuar no Atlas
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-400"
          >
            Sim, sair agora
          </button>
        </div>
      </div>
    </div>
  );
}
