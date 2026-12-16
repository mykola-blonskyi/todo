// Rule 30 (knowledge/business-rules.md). Same numbers as backend/src/limits.ts:
// the backend enforces them, this copy only sizes inputs and words messages.
export const LIMITS = {
  titleLength: 200, // List, Task, ListTemplate title, every checklist entry, Category name
  commentLength: 2000,
  tasksPerList: 500,
  checklistEntries: 500, // ListTemplate.taskTitles length
  listsPerUser: 200, // owned, archived ones not counted
  templatesPerUser: 50,
  invitationsPerDay: 20, // List and template invitations created, per rolling 24 hours
  requestsPerMinute: 300,
} as const;

export type LimitName = keyof typeof LIMITS;
