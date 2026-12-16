import type { Collaborator, Invitation } from '@features/list-sharing';
import type { Comment } from '@features/comments';

export interface Task {
  id: string;
  title: string;
  done: boolean;
  dueDate: string | null;
  comments: Comment[];
}

export interface ListDetailData {
  id: string;
  title: string;
  dueDate: string | null;
  isOwner: boolean;
  tasks: Task[];
  collaborators: Collaborator[];
  // Owner only; [] for everyone else.
  invitations: Invitation[];
  templateId: string | null;
  // Occurrence date for a template-spawned List - see ListMetaControls.
  createdAt: string;
  comments: Comment[];
  myCategory: { id: string; name: string } | null;
}
