// The quota shapes the readers produce and the phone renders.
export interface Limit { used: number; resetsAt: string | null }
export interface ClaudeQuota {
  email: string; org: string; plan: string;
  session: Limit | null; weekly: Limit | null; scoped: (Limit & { label: string }) | null;
  error: string | null; updatedAt: number | null;
}
export interface AgRow { label: string; left: number; resetsAt: string | null; gated: boolean }
export interface AgGroup { group: string; rows: AgRow[] }
export interface AntigravityQuota { plan: string; groups: AgGroup[]; running: boolean; error: string | null; updatedAt: number | null }
