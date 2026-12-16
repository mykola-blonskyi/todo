'use client';

import { useTranslations } from 'next-intl';
import { InvitationRow } from '@features/list-sharing';
import type { Collaborator, Invitation } from '@features/list-sharing';
import { TemplateCollaboratorRow } from './TemplateCollaboratorRow';
import { removeTemplateCollaboratorAction } from './actions';

interface TemplateCollaboratorsListProps {
  templateId: string;
  collaborators: Collaborator[];
  invitations: Invitation[];
}

// No empty state - same call as CollaboratorsList (list-sharing).
export function TemplateCollaboratorsList({
  templateId,
  collaborators,
  invitations,
}: TemplateCollaboratorsListProps) {
  const t = useTranslations('ListTemplates');

  if (collaborators.length === 0 && invitations.length === 0) {
    return null;
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-muted-foreground">
        {t('collaboratorsTitle')}
      </h2>
      <ul className="flex flex-col gap-2">
        {collaborators.map((collaborator) => (
          <TemplateCollaboratorRow
            key={collaborator.id}
            templateId={templateId}
            collaborator={collaborator}
          />
        ))}
        {invitations.map((invitation) => (
          <InvitationRow
            key={invitation.userId}
            invitation={invitation}
            onRemove={() =>
              removeTemplateCollaboratorAction(templateId, invitation.userId)
            }
          />
        ))}
      </ul>
    </section>
  );
}
