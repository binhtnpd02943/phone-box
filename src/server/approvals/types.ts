// Shapes and wire enumerations shared by the approval queue, the risk labels and the phone's cards.
export const RISK = { DANGER: 'danger', NETWORK: 'network', WRITE: 'write', READ: 'read', EXEC: 'exec' } as const;
export type Risk = (typeof RISK)[keyof typeof RISK];
export const KIND = { BASH: 'bash', EDIT: 'edit', QUESTION: 'question', TOOL: 'tool' } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];
export const DECISION = { ALLOW: 'allow', DENY: 'deny', MAC: 'mac' } as const;
export type Decision = (typeof DECISION)[keyof typeof DECISION];

/** What the phone sends back. `mac` hands the prompt back to Claude Code's own UI. */
export interface Answer { decision: Decision; always?: boolean; answers?: Record<string, string> }

/** The fields of Claude Code's hook input we use. Untrusted: it arrives over local HTTP. */
export interface HookInput {
  session_id?: unknown; cwd?: unknown; tool_name?: unknown; tool_input?: unknown; hook_event_name?: unknown;
  permission_suggestions?: unknown;
}

export interface Question { question: string; header: string; multiSelect: boolean; options: Array<{ label: string; description: string }> }
export interface DiffLine { op: '-' | '+'; text: string }

export interface Card {
  id: string; session: string; tool: string; kind: Kind; detail: string; description: string;
  project: string; cwd: string; risk: Risk; diff: DiffLine[]; questions: Question[];
  /** Label for "Yes, and don't ask again …", or '' when Claude Code offered no rule to remember. */
  always: string;
  createdAt: number; expiresAt: number;
}

/** What the waiting hook needs to build its reply. */
export interface Reply { answer: Answer; toolInput: Record<string, unknown>; suggestions: unknown[] }
