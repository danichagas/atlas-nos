import { useState } from 'react';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-20 text-2xl',
};

interface UserAvatarProps {
  name: string;
  title?: string;
  avatarUrl: string | null | undefined;
  size?: AvatarSize;
  className?: string;
}

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function UserAvatar({ name, title, avatarUrl, size = 'sm', className = '' }: UserAvatarProps) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const showImage = isSafeHttpUrl(avatarUrl) && brokenUrl !== avatarUrl;

  return (
    <span
      title={title ?? name}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-zinc-700/90 bg-zinc-800 font-semibold text-zinc-100 select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {showImage ? (
        <img
          src={avatarUrl!}
          alt={name}
          onError={() => setBrokenUrl(avatarUrl ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
}
