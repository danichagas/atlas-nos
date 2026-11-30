import { Camera, Check, Copy, Loader2, Trash2, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import type { AllowedMediaMimeType, CoupleMeResponse, PresignedUrlResponse, UserProfile } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

interface ProfileModalProps {
  isOpen: boolean;
  couple?: CoupleMeResponse;
  onClose: () => void;
  onProfileUpdated?: () => void;
}

export function ProfileModal({ isOpen, couple, onClose, onProfileUpdated }: ProfileModalProps) {
  const { user, refreshUser } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !user) return null;

  async function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type as AllowedMediaMimeType)) {
      setError('Escolha uma foto em JPEG, PNG ou WebP.');
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setError('A foto de perfil deve ter no máximo 5 MB.');
      return;
    }

    setError(null);
    setUploading(true);
    setUploadProgress(0);

    try {
      const presigned = await apiRequest<PresignedUrlResponse>('/auth/me/avatar/presigned-url', {
        method: 'POST',
        body: {
          filename: file.name,
          mimeType: file.type as AllowedMediaMimeType,
          fileSize: file.size,
        },
      });

      await uploadFileToPresignedUrl(presigned.uploadUrl, file, (percent) => {
        setUploadProgress(percent);
      });

      await apiRequest<UserProfile>('/auth/me/avatar', {
        method: 'PATCH',
        body: { fileKey: presigned.fileKey },
      });

      await refreshUser();
      onProfileUpdated?.();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Não foi possível atualizar sua foto de perfil.',
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  async function handleRemoveAvatar() {
    setError(null);
    setRemoving(true);
    try {
      await apiRequest<UserProfile>('/auth/me/avatar', { method: 'DELETE' });
      await refreshUser();
      onProfileUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a foto.');
    } finally {
      setRemoving(false);
    }
  }

  async function handleCopyInvite() {
    if (!couple?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(couple.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  }

  const busy = uploading || removing;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-[1080] flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="atlas-glass animate-vault-reveal w-full max-w-md rounded-3xl p-6"
      >
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
          <h2 id="profile-modal-title" className="font-serif text-2xl font-medium text-zinc-100">
            Perfil e Casal
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar perfil"
            className="flex size-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Foto e dados do usuário logado */}
        <div className="mt-5 flex items-center gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 p-4">
          <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="xl" />

          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-zinc-100">{user.name}</p>
            <p className="truncate text-xs text-zinc-400">{user.email}</p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-300 ${
                  busy ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                <span>{user.avatarUrl ? 'Trocar foto' : 'Enviar foto'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={(e) => void handleAvatarSelect(e)}
                  className="sr-only"
                />
              </label>

              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-rose-300 disabled:opacity-60"
                >
                  {removing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                  Remover
                </button>
              )}
            </div>
          </div>
        </div>

        {uploadProgress !== null && (
          <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5">
            <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
              <span>Enviando e ajustando retrato…</span>
              <span className="font-mono">{uploadProgress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-rose-400 transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
          >
            {error}
          </div>
        )}

        {/* Membros do Casal */}
        {couple && (
          <div className="mt-5 border-t border-zinc-800/80 pt-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Membros de {couple.name}</span>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1 font-mono text-[11px] text-zinc-400 transition hover:text-zinc-200"
              >
                {copiedCode ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                {couple.inviteCode}
              </button>
            </div>

            <div className="space-y-2">
              {couple.members.map((member) => {
                const isSelf = member.id === user.id;
                const liveAvatar = isSelf ? user.avatarUrl : member.avatarUrl;
                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar name={member.name} avatarUrl={liveAvatar} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-zinc-100">
                          {member.name} {isSelf && <span className="text-zinc-500">(você)</span>}
                        </p>
                        <p className="truncate text-[11px] text-zinc-500">{member.email}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
