'use client';

import { Button } from '@ui/components/button';
import { createListAction } from './actions';
import { Input } from '@ui/components/input';
import { LimitForm } from '@ui/limit-message';
import { LIMITS } from '@shared/lib/limits';
import { useTranslations } from 'next-intl';

export const CreateListForm = () => {
  const t = useTranslations('Lists');

  return (
    <LimitForm action={createListAction} className="flex gap-2">
      <Input
        name="title"
        placeholder={t('createPlaceholder')}
        aria-label={t('createPlaceholder')}
        required
        maxLength={LIMITS.titleLength}
      />
      <Button type="submit">{t('createButton')}</Button>
    </LimitForm>
  );
};
