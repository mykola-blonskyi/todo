import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithIntl } from './setup/render';
import { TemplateCollaboratorsList } from '@/features/list-templates/TemplateCollaboratorsList';

vi.mock('@/features/list-templates/actions', () => ({
  removeTemplateCollaboratorAction: vi.fn(),
}));

describe('TemplateCollaboratorsList', () => {
  it('renders nothing when there are no collaborators', () => {
    const { container } = renderWithIntl(
      <TemplateCollaboratorsList
        templateId="template-1"
        collaborators={[]}
        invitations={[]}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders a heading and a row per collaborator', () => {
    renderWithIntl(
      <TemplateCollaboratorsList
        templateId="template-1"
        collaborators={[
          {
            id: 'user-2',
            email: 'friend@example.com',
            name: 'Friend',
            image: null,
          },
          {
            id: 'user-3',
            email: 'other@example.com',
            name: 'Other',
            image: null,
          },
        ]}
        invitations={[]}
      />,
    );

    expect(screen.getByText('Default collaborators')).toBeInTheDocument();
    expect(screen.getByText('Friend')).toBeInTheDocument();
    expect(screen.getByText('Other')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2);
  });

  it('lists invitations by address, with no Remove on a declined one', () => {
    renderWithIntl(
      <TemplateCollaboratorsList
        templateId="template-1"
        collaborators={[]}
        invitations={[
          { userId: 'user-4', email: 'pending@example.com', status: 'pending' },
          {
            userId: 'user-5',
            email: 'declined@example.com',
            status: 'declined',
          },
        ]}
      />,
    );

    const pending = screen.getByText('pending@example.com').closest('li')!;
    const declined = screen.getByText('declined@example.com').closest('li')!;
    expect(within(pending).getByText('Pending')).toBeInTheDocument();
    expect(
      within(pending).getByRole('button', { name: 'Remove' }),
    ).toBeInTheDocument();
    expect(within(declined).getByText('Declined')).toBeInTheDocument();
    expect(
      within(declined).queryByRole('button', { name: 'Remove' }),
    ).not.toBeInTheDocument();
  });
});
