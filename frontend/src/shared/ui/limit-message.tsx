'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { LIMITS, type LimitName } from '@shared/lib/limits';
import { cn } from '@shared/lib/utils';

// What a Server Action returns when the backend refused a write for a Rule 30
// limit (see limitReached in graphql-client); nothing otherwise.
export type LimitResult = LimitName | null | undefined;

export function LimitMessage({
  limit,
  className,
}: {
  limit: LimitResult;
  className?: string;
}) {
  const t = useTranslations('Limits');
  if (!limit) return null;
  return (
    <p role="alert" className={cn('text-sm text-destructive', className)}>
      {t(limit, { count: LIMITS[limit] })}
    </p>
  );
}

// A plain `<form action>` that shows the refusal its action returns, so a
// Server Component can render a capped form without becoming a client one.
export function LimitForm({
  action,
  className,
  children,
}: {
  action: (formData: FormData) => Promise<LimitResult>;
  className?: string;
  children: React.ReactNode;
}) {
  const [limit, formAction] = useActionState(
    (_previous: LimitResult, formData: FormData) => action(formData),
    null,
  );
  return (
    <>
      <form action={formAction} className={className}>
        {children}
      </form>
      <LimitMessage limit={limit} />
    </>
  );
}
