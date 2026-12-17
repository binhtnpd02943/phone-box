import crypto from 'node:crypto';
import path from 'node:path';

/** What the phone sends back. `mac` hands the prompt back to Claude Code's own UI. */
export interface Answer { decision: 'allow' | 'deny' | 'mac'; always?: boolean; answers?: Record<string, string> }

/** The fields of Claude Code's hook input we use. Untrusted: it arrives over local HTTP. */
export interface HookInput {
  session_id?: unknown; cwd?: unknown; tool_name?: unknown; tool_input?: unknown; hook_event_name?: unknown;
  permission_suggestions?: unknown;
}

export type Risk = 'danger' | 'network' | 'write' | 'read' | 'exec';
export type Kind = 'bash' | 'edit' | 'question' | 'tool';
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

const MAX_DETAIL = 300;
const MAX_DIFF_LINES = 12;
const MAX_LINE = 160;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function describeTool(tool: string, input: unknown): string {
  const i = obj(input);
  const text = str(i.command) || str(i.file_path) || str(i.url) || str(i.pattern) || str(i.description)
    || (Object.keys(i).length ? JSON.stringify(i) : tool);
  return text.slice(0, MAX_DETAIL);
}

const DANGER = [
  /\brm\s+(-\w*\s+)*-\w*[rf]/, /\bsudo\b/, /\bmkfs\b/, /\bdd\s+if=/, /\bch(mod|own)\s+-\w*R/,
  /\bgit\s+push\b.*(--force\b|\s-f\b)/, /\bgit\s+reset\s+--hard\b/, /\bgit\s+clean\s+-\w*f/, /\bgit\s+branch\s+-D\b/,
  /\bdrop\s+(table|database)\b/i, /\bkill\s+-9\b/, /\bshutdown\b|\breboot\b/,
];
const NETWORK = /\b(curl|wget|ssh|scp|rsync|nc)\b|\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci|publish)\b|\bpip3?\s+install\b|\bbrew\s+install\b|\bgit\s+(push|pull|fetch|clone)\b/;
const WRITE = /(^|[^>&])>>?\s*[^&\s]|\b(mv|cp|mkdir|touch|rm|tee|ln)\b|\bsed\s+-i\b|\bgit\s+(commit|add|checkout|switch|merge|rebase|stash|tag|restore)\b/;
const READ = /^\s*(ls|cat|head|tail|grep|rg|find|pwd|echo|wc|which|stat|file|du|df|tree|git\s+(status|log|diff|show|branch|remote)|node\s+--test|(npm|pnpm|yarn|bun)\s+(test|run\s+(test|lint|typecheck)))\b/;

/** Best-effort risk label for the phone. Never used to decide anything on the user's behalf. */
export function riskOf(tool: string, input: unknown): Risk {
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return 'write';
  if (['WebFetch', 'WebSearch'].includes(tool)) return 'network';
  if (['Read', 'Glob', 'Grep', 'LS', 'AskUserQuestion'].includes(tool)) return 'read';
  if (tool !== 'Bash') return 'exec';
  const cmd = str(obj(input).command);
  if (DANGER.some(re => re.test(cmd))) return 'danger';
  if (NETWORK.test(cmd)) return 'network';
  if (WRITE.test(cmd)) return 'write';
  return READ.test(cmd) ? 'read' : 'exec';
}

const lines = (s: string) => s.split('\n').filter((l, i, a) => l || i < a.length - 1);

/** A short -/+ preview of an Edit/Write/MultiEdit request. */
export function diffOf(tool: string, input: unknown): DiffLine[] {
  const i = obj(input);
  const pairs: Array<[string, string]> = tool === 'Edit' ? [[str(i.old_string), str(i.new_string)]]
    : tool === 'MultiEdit' && Array.isArray(i.edits) ? i.edits.map(e => [str(obj(e).old_string), str(obj(e).new_string)] as [string, string])
    : tool === 'Write' ? [['', str(i.content)]] : [];
  const out: DiffLine[] = pairs.flatMap(([a, b]) => [
    ...lines(a).map(text => ({ op: '-' as const, text })), ...lines(b).map(text => ({ op: '+' as const, text })),
  ]);
  return out.slice(0, MAX_DIFF_LINES).map(l => ({ ...l, text: cut(l.text, MAX_LINE) }));
}

/** AskUserQuestion's questions, trimmed to what the phone can show. */
export function questionsOf(input: unknown): Question[] {
  const qs = obj(input).questions;
  if (!Array.isArray(qs)) return [];
  return qs.slice(0, 4).map(q => obj(q)).filter(q => str(q.question)).map(q => ({
    question: cut(str(q.question), 300), header: cut(str(q.header), 40), multiSelect: q.multiSelect === true,
    options: (Array.isArray(q.options) ? q.options : []).slice(0, 6).map(o => obj(o))
      .filter(o => str(o.label)).map(o => ({ label: cut(str(o.label), 80), description: cut(str(o.description), 200) })),
  }));
}

/** Phone label for the first rule Claude Code suggests remembering, '' if there is none. */
export function alwaysLabel(suggestions: unknown[]): string {
  for (const s of suggestions.map(obj)) {
    if (s.type === 'setMode' && s.mode === 'acceptEdits') return 'Yes, allow all edits this session';
    if (s.type === 'addRules' && Array.isArray(s.rules)) {
      const r = obj(s.rules[0]);
      const what = str(r.ruleContent) || str(r.toolName);
      if (what) return `Yes, and don’t ask again for ${cut(what, 80)}`;
    }
    if (s.type === 'addDirectories') return 'Yes, and allow this folder';
  }
  return suggestions.length ? 'Yes, and don’t ask again' : '';
}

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
  const decision = answer.decision === 'deny'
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
    const tool = str(input.tool_name) || 'Tool';
    const cwd = str(input.cwd);
    const toolInput = obj(input.tool_input);
    const risk = riskOf(tool, toolInput);
    const kind: Kind = tool === 'Bash' ? 'bash' : tool === 'AskUserQuestion' ? 'question'
      : ['Edit', 'Write', 'MultiEdit'].includes(tool) ? 'edit' : 'tool';
    // remembering a destructive command or a question answer would be a footgun
    const suggestions = Array.isArray(input.permission_suggestions) && risk !== 'danger' && kind !== 'question'
      ? input.permission_suggestions : [];
    return new Promise(resolve => {
      const id = crypto.randomUUID();
      const now = Date.now();
      const timer = setTimeout(() => this.finish(id, null), timeoutMs);
      signal?.addEventListener('abort', () => this.finish(id, null), { once: true });
      this.cards.push({
        id, tool, kind, risk, session: str(input.session_id), detail: describeTool(tool, toolInput),
        description: cut(str(toolInput.description), 200), project: cwd ? path.basename(cwd) : '', cwd,
        diff: kind === 'edit' ? diffOf(tool, toolInput) : [], questions: kind === 'question' ? questionsOf(toolInput) : [],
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
    if (answer.decision === 'mac') return this.finish(id, null);
    if (answer.decision === 'allow' && card.kind === 'question' && !(answer.answers && validAnswers(card, answer.answers))) return false;
    if (answer.decision !== 'allow' && answer.answers) return false;
    if (answer.always && !card.always) return false;
    return this.finish(id, { answer, toolInput: card.toolInput, suggestions: card.suggestions });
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

  private finish(id: string, reply: Reply | null): boolean {
    const card = this.cards.find(c => c.id === id);
    if (!card) return false;
    this.cards = this.cards.filter(c => c.id !== id);
    card.done(reply);
    this.onChange(this.list());
    return true;
  }
}
