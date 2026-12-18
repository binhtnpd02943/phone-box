// A best-effort risk label for a tool request, shown on the phone's card.
import { obj, strOf } from '../lib/guards.ts';
import { RISK, type Risk } from './types.ts';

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
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return RISK.WRITE;
  if (['WebFetch', 'WebSearch'].includes(tool)) return RISK.NETWORK;
  if (['Read', 'Glob', 'Grep', 'LS', 'AskUserQuestion'].includes(tool)) return RISK.READ;
  if (tool !== 'Bash') return RISK.EXEC;
  const cmd = strOf(obj(input).command);
  if (DANGER.some(re => re.test(cmd))) return RISK.DANGER;
  if (NETWORK.test(cmd)) return RISK.NETWORK;
  if (WRITE.test(cmd)) return RISK.WRITE;
  return READ.test(cmd) ? RISK.READ : RISK.EXEC;
}
