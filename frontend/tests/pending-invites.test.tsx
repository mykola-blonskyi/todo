import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from './setup/render';
import { PendingInvites } from '@/features/list-sharing/PendingInvites';

vi.mock('@/features/list-sharing/actions', () => ({
  acceptInviteAction: vi.fn(),
  declineInviteAction: vi.fn(),
  acceptTemplateInviteAction: vi.fn(),
  declineTemplateInviteAction: vi.fn(),
}));

describe('PendingInvites', () => {
  it('renders nothing when there are no pending invites', () => {
    // useTranslations() is called unconditionally before the early return,
    // so this still needs the intl provider even though nothing renders.
    const { container } = renderWithIntl(<PendingInvites invites={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders a heading and a row per pending invite', () => {
    renderWithIntl(
      <PendingInvites
        invites={[
          { id: 'share-1', kind: 'list', title: 'Groceries' },
          { id: 'invite-2', kind: 'template', title: 'Weekly chores' },
        ]}
      />,
    );

    expect(screen.getByText('Pending invites')).toBeInTheDocument();
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('Weekly chores')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Accept' })).toHaveLength(2);
  });
});
