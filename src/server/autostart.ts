// Starts the daemon at login with launchd (or with --uninstall removes it). Logs go to data/daemon.log.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LABEL = 'com.phonebox.daemon';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function plist(nodePath: string, repoDir: string): string {
  const log = path.join(repoDir, 'data', 'daemon.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(nodePath)}</string><string>src/server/index.ts</string></array>
  <key>WorkingDirectory</key><string>${xml(repoDir)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

if (import.meta.main) {
  const file = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
  const domain = `gui/${process.getuid!()}`;
  // bootout fails when the agent isn't loaded yet; that's fine
  try { execFileSync('/bin/launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' }); } catch { /* not loaded */ }
  if (process.argv.includes('--uninstall')) {
    fs.rmSync(file, { force: true });
    console.log('PhoneBox no longer starts at login.');
  } else {
    const repo = path.resolve('.');
    fs.mkdirSync(path.join(repo, 'data'), { recursive: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // shortcut: pins the current node binary (nvm path); re-run after switching Node versions.
    fs.writeFileSync(file, plist(process.execPath, repo));
    execFileSync('/bin/launchctl', ['bootstrap', domain, file]);
    console.log(`PhoneBox starts at login (${file}). Logs: data/daemon.log`);
  }
}
