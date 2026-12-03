import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let current: Pending | null = null;
const listeners = new Set<(p: Pending | null) => void>();

function publish(next: Pending | null) {
  current = next;
  listeners.forEach((l) => l(next));
}

/**
 * Styled replacement for window.confirm. Resolves true on confirm, false on
 * cancel, Escape or outside dismissal. A newer request cancels an open one.
 * Falls back to false when no ConfirmHost is mounted, so nothing destructive
 * runs without an answer.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (listeners.size === 0) return Promise.resolve(false);
  current?.resolve(false);
  return new Promise<boolean>((resolve) => publish({ ...options, resolve }));
}

export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(current);

  useEffect(() => {
    listeners.add(setPending);
    return () => {
      listeners.delete(setPending);
      if (listeners.size === 0 && current) {
        current.resolve(false);
        current = null;
      }
    };
  }, []);

  function answer(ok: boolean) {
    // Read the module value: Radix fires onOpenChange(false) right after the
    // action click, before React re-renders, so the state copy is stale.
    if (!current) return;
    const p = current;
    publish(null);
    p.resolve(ok);
  }

  return (
    <AlertDialog open={!!pending} onOpenChange={(open) => !open && answer(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
          {pending?.description && <AlertDialogDescription>{pending.description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answer(false)}>{pending?.cancelLabel ?? "Cancel"}</AlertDialogCancel>
          <AlertDialogAction
            className={cn(pending?.destructive && buttonVariants({ variant: "destructive" }))}
            onClick={() => answer(true)}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
