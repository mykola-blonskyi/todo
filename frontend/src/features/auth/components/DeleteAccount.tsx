import { getTranslations } from 'next-intl/server';
import { graphqlFetch } from '@shared/lib/graphql-client';
import { ConfirmButton } from '@ui/confirm-button';
import { deleteAccountAction } from '../actions';

interface DeleteAccountProps {
  locale: string;
}

// Rule 31: the User is told how many Lists other people will lose, both here
// and in the confirm(), before anything is deleted.
export async function DeleteAccount({ locale }: DeleteAccountProps) {
  const [t, { me }] = await Promise.all([
    getTranslations('Settings'),
    graphqlFetch<{ me: { ownedSharedListCount: number } }>(
      `query OwnedSharedListCount { me { ownedSharedListCount } }`,
    ),
  ]);
  const count = me.ownedSharedListCount;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
      <p className="min-w-0 max-w-prose text-sm text-muted-foreground">
        {t('deleteAccountExplanation', { count })}
      </p>
      <ConfirmButton
        action={deleteAccountAction.bind(null, locale)}
        label={t('deleteAccountButton')}
        confirmMessage={t('deleteAccountConfirm', { count })}
      />
    </div>
  );
}
