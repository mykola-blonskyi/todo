import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithIntl } from './setup/render';
import userEvent from '@testing-library/user-event';
import { CollaboratorsList } from '@/features/list-sharing/CollaboratorsList';
import { removeCollaboratorAction } from '@/features/list-sharing/actions';

vi.mock('@/features/list-sharing/actions', () => ({
  removeCollaboratorAction: vi.fn(),
  leaveListAction: vi.fn(),
}));

describe('CollaboratorsList', () => {
  it('renders nothing when there are no collaborators', () => {
    // useTranslations() runs before the early return, so this still needs
    // the intl provider even though nothing renders.
    const { container } = renderWithIntl(
      <CollaboratorsList
        listId="list-1"
        collaborators={[]}
        invitations={[]}
        isOwner
        myUserId="user-1"
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders a heading and a row per collaborator, gated correctly per viewer', () => {
    renderWithIntl(
      <CollaboratorsList
        listId="list-1"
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
        isOwner={false}
        myUserId="user-2"
      />,
    );

    expect(screen.getByText('Collaborators')).toBeInTheDocument();
    expect(screen.getByText('Friend')).toBeInTheDocument();
    expect(screen.getByText('Other')).toBeInTheDocument();
    // Only the acting user's own row gets a Leave action.
    expect(screen.getAllByRole('button', { name: 'Leave' })).toHaveLength(1);
    expect(
      screen.queryByRole('button', { name: 'Remove' }),
    ).not.toBeInTheDocument();
  });

  it('gives the owner a Remove action on every row', () => {
    renderWithIntl(
      <CollaboratorsList
        listId="list-1"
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
        isOwner
        myUserId="owner-id"
      />,
    );

    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: 'Leave' }),
    ).not.toBeInTheDocument();
  });

  it('shows the owner pending and declined invitations by address only, removable only while pending', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <CollaboratorsList
        listId="list-1"
        collaborators={[]}
        invitations={[
          { userId: 'user-4', email: 'pending@example.com', status: 'pending' },
          {
            userId: 'user-5',
            email: 'declined@example.com',
            status: 'declined',
          },
        ]}
        isOwner
        myUserId="owner-id"
      />,
    );

    const pending = screen.getByText('pending@example.com').closest('li')!;
    const declined = screen.getByText('declined@example.com').closest('li')!;
    expect(within(pending).getByText('Pending')).toBeInTheDocument();
    expect(within(declined).getByText('Declined')).toBeInTheDocument();
    expect(
      within(declined).queryByRole('button', { name: 'Remove' }),
    ).not.toBeInTheDocument();

    await user.click(within(pending).getByRole('button', { name: 'Remove' }));
    expect(removeCollaboratorAction).toHaveBeenCalledWith('list-1', 'user-4');
  });
});
