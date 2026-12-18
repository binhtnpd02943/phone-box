// Daemon entry (the launchd plist runs this file): load config, start the cockpit, print the pairing URL.
import { DEFAULT_PORT } from './constants.ts';
import { loadDeckConfig, loadToken } from './config.ts';
import { MacBridge } from './mac/bridge.ts';
import { createCockpit } from './app.ts';

if (import.meta.main) {
  const cfg = loadDeckConfig();
  const token = loadToken();
  const mac = new MacBridge();
  await mac.ensureHelper();
  const port = Number(process.env.PORT) || cfg.port || DEFAULT_PORT;
  const { server } = createCockpit({ cfg, token, mac });
  server.listen(port, '0.0.0.0', () => {
    console.log(`\n  PhoneBox Mac is running\n`);
    console.log(`  Open this on the iPhone (same Wi-Fi), then Share → Add to Home Screen:`);
    console.log(`  http://${mac.lanIp() || 'localhost'}:${port}/?t=${token}\n`);
    console.log(`  Desktop preview: http://localhost:${port}/?frame=1&t=${token}\n`);
  });
}
