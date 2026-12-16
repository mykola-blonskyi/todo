'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@ui/components/button';
import { Card, CardContent } from '@ui/components/card';
import { Badge } from '@ui/components/badge';
import {
  acceptInviteAction,
  declineInviteAction,
  acceptTemplateInviteAction,
  declineTemplateInviteAction,
} from './actions';
import type { PendingInvite } from './types';

const RESPOND = {
  list: { accept: acceptInviteAction, decline: declineInviteAction },
  template: {
    accept: acceptTemplateInviteAction,
    decline: declineTemplateInviteAction,
  },
} as const;

interface PendingInviteRowProps {
  invite: PendingInvite;
}

export function PendingInviteRow({ invite }: PendingInviteRowProps) {
  const t = useTranslations('Sharing');
  const [isPending, startTransition] = useTransition();
  const respond = RESPOND[invite.kind];

  return (
    <li>
      <Card>
        <CardContent className="flex items-center justify-between gap-3 p-4">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{invite.title}</span>
            {invite.kind === 'template' ? (
              <Badge variant="secondary" className="shrink-0">
                {t('templateInvite')}
              </Badge>
            ) : null}
          </span>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={() =>
                startTransition(() => {
                  void respond.accept(invite.id);
                })
              }
            >
              {t('acceptButton')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() =>
                startTransition(() => {
                  void respond.decline(invite.id);
                })
              }
            >
              {t('declineButton')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </li>
  );
}
