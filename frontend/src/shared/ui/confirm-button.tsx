'use client';

import { useTransition } from 'react';
import { Button } from '@/shared/ui/components/button';

interface ConfirmButtonProps {
  action: () => Promise<void>;
  label: string;
  confirmMessage: string;
}

// A native confirm() before an irreversible action - the only client JS the
// pages using it need. Everything else stays a Server Component.
export function ConfirmButton({
  action,
  label,
  confirmMessage,
}: ConfirmButtonProps) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="destructive"
      disabled={isPending}
      onClick={() => {
        if (window.confirm(confirmMessage)) {
          startTransition(() => {
            void action();
          });
        }
      }}
    >
      {label}
    </Button>
  );
}
