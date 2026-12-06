import { cn } from '@/lib/utils';
import { avatarTone, initialsOf } from '@/lib/avatar';

/** Decorative initials circle; the name is always shown next to it, so it stays hidden from screen readers. */
export function UserAvatar({ name, seed, size = 'sm', className }: { name: string | null | undefined; seed: string | null | undefined; size?: 'xs' | 'sm' | 'md'; className?: string | undefined }) {
  const dims = size === 'xs' ? 'size-5 text-[9px]' : size === 'sm' ? 'size-6 text-[10px]' : 'size-8 text-xs';
  if (!seed) return <span aria-hidden="true" className={cn('inline-flex shrink-0 rounded-full border border-dashed border-muted-foreground/50', dims, className)} />;
  return <span aria-hidden="true" className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none', dims, avatarTone(seed), className)}>{initialsOf(name)}</span>;
}
