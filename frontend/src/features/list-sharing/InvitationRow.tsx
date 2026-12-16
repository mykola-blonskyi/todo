'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Mail } from 'lucide-react';
import { Badge } from '@ui/components/badge';
import { Button } from '@ui/components/button';
import type { Invitation } from './types';

interface InvitationRowProps {
  invitation: Invitation;
  onRemove: () => Promise<unknown>;
}

// Owner-only. A declined invitation offers no Remove: the refusal stays on
// record (Rule 4), and the backend refuses to delete it.
export function InvitationRow({ invitation, onRemove }: InvitationRowProps) {
  const t = useTranslations('Sharing');
  const [isPending, startTransition] = useTransition();
  const isPendingInvite = invitation.status === 'pending';

  return (
    <li className="flex items-center gap-3 rounded-lg border p-3">
      <Mail className="h-8 w-8 shrink-0 rounded-full bg-muted p-1.5 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-sm">
        {invitation.email}
      </span>
      <Badge variant={isPendingInvite ? 'secondary' : 'outline'}>
        {isPendingInvite ? t('statusPending') : t('statusDeclined')}
      </Badge>
      {isPendingInvite ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() =>
            startTransition(() => {
              void onRemove();
            })
          }
        >
          {t('removeButton')}
        </Button>
      ) : null}
    </li>
  );
}
