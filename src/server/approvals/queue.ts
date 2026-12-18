// The queue of pending Claude Code permission prompts, and the hook reply built from the phone's answer.
import crypto from 'node:crypto';
import path from 'node:path';
import { MAX_DESCRIPTION } from '../constants.ts';
import { cut, obj, strOf } from '../lib/guards.ts';
import { alwaysLabel, describeTool, diffOf, questionsOf } from './cards.ts';
import { riskOf } from './risk.ts';
import { DECISION, KIND, RISK, type Answer, type Card, type HookInput, type Kind, type Reply } from './types.ts';

/** Checks the phone's answers against the card: every key a question, every value its own option labels. */
function validAnswers(card: Card, answers: Record<string, string>): boolean {
  const entries = Object.entries(answers);
  if (!entries.length || entries.length > card.questions.length) return false;
  return entries.every(([q, a]) => {
    const question = card.questions.find(x => x.question === q);
    if (!question || typeof a !== 'string') return false;
    const picked = question.multiSelect ? a.split(', ') : [a];
    return picked.length > 0 && picked.every(p => question.options.some(o => o.label === p));
  });
}

export function hookOutput(reply: Reply) {
  const { answer, toolInput, suggestions } = reply;
  const decision = answer.decision === DECISION.DENY
    ? { behavior: 'deny', message: 'Denied from the PhoneBox iPhone.' }
    : {
        behavior: 'allow',
        ...(answer.always && suggestions.length ? { updatedPermissions: suggestions } : {}),
        // AskUserQuestion needs the answers in updatedInput; the docs say it replaces the whole input
        ...(answer.answers ? { updatedInput: { ...toolInput, answers: answer.answers } } : {}),
      };
  return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
}

type Pending = Card & { done: (r: Reply | null) => void; toolInput: Record<string, unknown>; suggestions: unknown[] };

/** Pending Claude Code permission prompts, oldest first. Each hook call waits on its own card. */
export class ApprovalQueue {
  private cards: Pending[] = [];
  private onChange: (cards: Card[]) => void;

  constructor(onChange: (cards: Card[]) => void) {
    this.onChange = onChange;
  }

  /** msLeft lets the phone run its countdown without trusting its own clock against the Mac's. */
  list(): Array<Card & { msLeft: number }> {
    const now = Date.now();
    return this.cards.map(({ done, toolInput, suggestions, ...c }) => ({ ...c, msLeft: Math.max(0, c.expiresAt - now) }));
  }

  /** Resolves with the phone's answer, or null (timeout / withdrawn / "answer on Mac") so Claude Code asks itself. */
  request(input: HookInput, timeoutMs: number, signal?: AbortSignal): Promise<Reply | null> {
    const tool = strOf(input.tool_name) || 'Tool';
    const cwd = strOf(input.cwd);
    const toolInput = obj(input.tool_input);
    const risk = riskOf(tool, toolInput);
    const kind: Kind = tool === 'Bash' ? KIND.BASH : tool === 'AskUserQuestion' ? KIND.QUESTION
      : ['Edit', 'Write', 'MultiEdit'].includes(tool) ? KIND.EDIT : KIND.TOOL;
    // remembering a destructive command or a question answer would be a footgun
    const suggestions = Array.isArray(input.permission_suggestions) && risk !== RISK.DANGER && kind !== KIND.QUESTION
      ? input.permission_suggestions : [];
    return new Promise(resolve => {
      const id = crypto.randomUUID();
      const now = Date.now();
      const timer = setTimeout(() => this.finish(id, null), timeoutMs);
      signal?.addEventListener('abort', () => this.finish(id, null), { once: true });
      this.cards.push({
        id, tool, kind, risk, session: strOf(input.session_id), detail: describeTool(tool, toolInput),
        description: cut(strOf(toolInput.description), MAX_DESCRIPTION), project: cwd ? path.basename(cwd) : '', cwd,
        diff: kind === KIND.EDIT ? diffOf(tool, toolInput) : [], questions: kind === KIND.QUESTION ? questionsOf(toolInput) : [],
        always: alwaysLabel(suggestions), createdAt: now, expiresAt: now + timeoutMs, toolInput, suggestions,
        done: r => { clearTimeout(timer); resolve(r); },
      });
      this.onChange(this.list());
    });
  }

  /** False when the card is gone or the answer does not fit it. */
  resolve(id: string, answer: Answer): boolean {
    const card = this.cards.find(c => c.id === id);
    if (!card) return false;
    if (answer.decision === DECISION.MAC) return this.finish(id, null);
    if (answer.decision === DECISION.ALLOW && card.kind === KIND.QUESTION && !(answer.answers && validAnswers(card, answer.answers))) return false;
    if (answer.decision !== DECISION.ALLOW && answer.answers) return false;
    if (answer.always && !card.always) return false;
    return this.finish(id, { answer, toolInput: card.toolInput, suggestions: card.suggestions });
  }

  /**
   * Claude Code keeps the hook waiting when the user answers in the terminal; its next events show that it went on.
   * PostToolUse withdraws the card of that same request, Stop / UserPromptSubmit every card of the session.
   */
  withdraw(event: HookInput): number {
    const session = strOf(event.session_id);
    if (!session) return 0;
    const sameRequest = strOf(event.hook_event_name) === 'PostToolUse';
    const tool = strOf(event.tool_name);
    const detail = describeTool(tool, event.tool_input);
    const hits = this.cards.filter(c => c.session === session && (!sameRequest || (c.tool === tool && c.detail === detail)));
    // PostToolUse ends one request: two identical pending ones are told apart by age
    (sameRequest ? hits.slice(0, 1) : hits).forEach(c => this.finish(c.id, null));
    return hits.length;
  }

  private finish(id: string, reply: Reply | null): boolean {
    const card = this.cards.find(c => c.id === id);
    if (!card) return false;
    this.cards = this.cards.filter(c => c.id !== id);
    card.done(reply);
    this.onChange(this.list());
    return true;
  }
}
