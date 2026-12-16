'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { LIMITS } from '@shared/lib/limits';
import { Button } from '@ui/components/button';
import { Input } from '@ui/components/input';
import { Label } from '@ui/components/label';
import { cn } from '@shared/lib/utils';
import type { InviteOutcome } from './types';

const MESSAGE_KEY = {
  sent: 'Sharing.inviteSent',
  invalid: 'Sharing.inviteInvalid',
  declined: 'Sharing.inviteDeclined',
  limit: 'Limits.invitationsPerDay',
  error: 'Sharing.inviteError',
} as const satisfies Record<InviteOutcome, string>;

interface InviteByEmailFormProps {
  invite: (email: string) => Promise<InviteOutcome>;
}

// Invites by exact address to a List or a template (Rules 4 and 14). A sent
// invitation reads the same whether or not the address has an account here.
export function InviteByEmailForm({ invite }: InviteByEmailFormProps) {
  const t = useTranslations('Sharing');
  // Root-scoped: the limit refusal reads from Limits, like every other cap.
  const tAll = useTranslations();
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{
    outcome: InviteOutcome;
    email: string;
    count: number;
  } | null>(null);
  const inputId = useId();
  const statusId = useId();

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const email = String(new FormData(form).get('email') ?? '').trim();
        startTransition(async () => {
          const outcome = await invite(email);
          setResult((previous) => ({
            outcome,
            email,
            count: (previous?.count ?? 0) + 1,
          }));
          if (outcome === 'sent') {
            form.reset();
          }
        });
      }}
    >
      <Label htmlFor={inputId}>{t('emailLabel')}</Label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          name="email"
          type="email"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder={t('emailPlaceholder')}
          aria-describedby={statusId}
          aria-invalid={result?.outcome === 'invalid' || undefined}
        />
        <Button type="submit" disabled={isPending}>
          {t('inviteButton')}
        </Button>
      </div>
      {/* Mounted whether or not there's anything to say: several screen
          readers skip a live region that appears together with its first
          message. The alternating zero-width space makes the same message
          twice in a row still change, so it is announced again. */}
      <p
        id={statusId}
        role="status"
        aria-live="polite"
        className={cn(
          'text-xs',
          result?.outcome === 'sent'
            ? 'text-muted-foreground'
            : 'text-destructive',
        )}
      >
        {result
          ? tAll(MESSAGE_KEY[result.outcome], {
              email: result.email,
              count: LIMITS.invitationsPerDay,
            })
          : null}
        {result && result.count % 2 === 0 ? '​' : null}
      </p>
    </form>
  );
}
