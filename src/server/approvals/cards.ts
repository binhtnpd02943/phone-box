// What the phone's card shows for a request: the detail line, the edit preview, the questions and the "always" label.
import {
  MAX_DETAIL, MAX_DIFF_LINES, MAX_HEADER, MAX_LINE, MAX_OPTIONS, MAX_OPTION_DESCRIPTION, MAX_OPTION_LABEL,
  MAX_QUESTION, MAX_QUESTIONS, MAX_RULE_LABEL,
} from '../constants.ts';
import { cut, obj, strOf } from '../lib/guards.ts';
import type { DiffLine, Question } from './types.ts';

export function describeTool(tool: string, input: unknown): string {
  const i = obj(input);
  const text = strOf(i.command) || strOf(i.file_path) || strOf(i.url) || strOf(i.pattern) || strOf(i.description)
    || (Object.keys(i).length ? JSON.stringify(i) : tool);
  return text.slice(0, MAX_DETAIL);
}

const lines = (s: string) => s.split('\n').filter((l, i, a) => l || i < a.length - 1);

/** A short -/+ preview of an Edit/Write/MultiEdit request. */
export function diffOf(tool: string, input: unknown): DiffLine[] {
  const i = obj(input);
  const pairs: Array<[string, string]> = tool === 'Edit' ? [[strOf(i.old_string), strOf(i.new_string)]]
    : tool === 'MultiEdit' && Array.isArray(i.edits) ? i.edits.map(e => [strOf(obj(e).old_string), strOf(obj(e).new_string)] as [string, string])
    : tool === 'Write' ? [['', strOf(i.content)]] : [];
  const out: DiffLine[] = pairs.flatMap(([a, b]) => [
    ...lines(a).map(text => ({ op: '-' as const, text })), ...lines(b).map(text => ({ op: '+' as const, text })),
  ]);
  return out.slice(0, MAX_DIFF_LINES).map(l => ({ ...l, text: cut(l.text, MAX_LINE) }));
}

/** AskUserQuestion's questions, trimmed to what the phone can show. */
export function questionsOf(input: unknown): Question[] {
  const qs = obj(input).questions;
  if (!Array.isArray(qs)) return [];
  return qs.slice(0, MAX_QUESTIONS).map(q => obj(q)).filter(q => strOf(q.question)).map(q => ({
    question: cut(strOf(q.question), MAX_QUESTION), header: cut(strOf(q.header), MAX_HEADER), multiSelect: q.multiSelect === true,
    options: (Array.isArray(q.options) ? q.options : []).slice(0, MAX_OPTIONS).map(o => obj(o))
      .filter(o => strOf(o.label)).map(o => ({ label: cut(strOf(o.label), MAX_OPTION_LABEL), description: cut(strOf(o.description), MAX_OPTION_DESCRIPTION) })),
  }));
}

/** Phone label for the first rule Claude Code suggests remembering, '' if there is none. */
export function alwaysLabel(suggestions: unknown[]): string {
  for (const s of suggestions.map(obj)) {
    if (s.type === 'setMode' && s.mode === 'acceptEdits') return 'Yes, allow all edits this session';
    if (s.type === 'addRules' && Array.isArray(s.rules)) {
      const r = obj(s.rules[0]);
      const what = strOf(r.ruleContent) || strOf(r.toolName);
      if (what) return `Yes, and don’t ask again for ${cut(what, MAX_RULE_LABEL)}`;
    }
    if (s.type === 'addDirectories') return 'Yes, and allow this folder';
  }
  return suggestions.length ? 'Yes, and don’t ask again' : '';
}
