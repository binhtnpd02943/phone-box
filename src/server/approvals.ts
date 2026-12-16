import crypto from 'node:crypto';
import path from 'node:path';

export type Decision = 'allow' | 'deny';

/** The fields of Claude Code's hook input we use. Untrusted: it arrives over local HTTP. */
export interface HookInput {
  session_id?: unknown; cwd?: unknown; tool_name?: unknown; tool_input?: unknown; hook_event_name?: unknown;
}

export interface Card { id: string; session: string; tool: string; detail: string; project: string; createdAt: number }

const MAX_DETAIL = 300;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function describeTool(tool: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const text = str(i.command) || str(i.file_path) || str(i.url) || str(i.pattern) || str(i.description)
    || (Object.keys(i).length ? JSON.stringify(i) : tool);
  return text.slice(0, MAX_DETAIL);
}

export function hookOutput(decision: Decision) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: 'Denied from the PhoneBox iPhone.' },
    },
  };
}

/** Pending Claude Code permission prompts, oldest first. Each hook call waits on its own card. */
export class ApprovalQueue {
  private cards: Array<Card & { done: (d: Decision | null) => void }> = [];
  private onChange: (cards: Card[]) => void;

  constructor(onChange: (cards: Card[]) => void) {
    this.onChange = onChange;
  }

  list(): Card[] {
    return this.cards.map(({ done, ...c }) => c);
  }

  /** Resolves with the phone's decision, or null (timeout / withdrawn) so Claude Code asks in the terminal. */
  request(input: HookInput, timeoutMs: number, signal?: AbortSignal): Promise<Decision | null> {
    const tool = str(input.tool_name) || 'Tool';
    const cwd = str(input.cwd);
    return new Promise(resolve => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => this.finish(id, null), timeoutMs);
      signal?.addEventListener('abort', () => this.finish(id, null), { once: true });
      this.cards.push({
        id, tool, session: str(input.session_id), detail: describeTool(tool, input.tool_input),
        project: cwd ? path.basename(cwd) : '', createdAt: Date.now(),
        done: d => { clearTimeout(timer); resolve(d); },
      });
      this.onChange(this.list());
    });
  }

  resolve(id: string, decision: Decision): boolean {
    return this.finish(id, decision);
  }

  /**
   * Claude Code keeps the hook waiting when the user answers in the terminal; its next events show that it went on.
   * PostToolUse withdraws the card of that same request, Stop / UserPromptSubmit every card of the session.
   */
  withdraw(event: HookInput): number {
    const session = str(event.session_id);
    if (!session) return 0;
    const sameRequest = str(event.hook_event_name) === 'PostToolUse';
    const tool = str(event.tool_name);
    const detail = describeTool(tool, event.tool_input);
    const hits = this.cards.filter(c => c.session === session && (!sameRequest || (c.tool === tool && c.detail === detail)));
    // PostToolUse ends one request: two identical pending ones are told apart by age
    (sameRequest ? hits.slice(0, 1) : hits).forEach(c => this.finish(c.id, null));
    return hits.length;
  }

  private finish(id: string, decision: Decision | null): boolean {
    const card = this.cards.find(c => c.id === id);
    if (!card) return false;
    this.cards = this.cards.filter(c => c.id !== id);
    card.done(decision);
    this.onChange(this.list());
    return true;
  }
}
