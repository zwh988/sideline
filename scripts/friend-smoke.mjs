// `npm run friend-smoke`: checks friend play against the real Nostr relays (each relay, then a game).
import { spawnSync } from 'node:child_process';
const r = spawnSync('npx', ['vitest', 'run', 'src/friend/friend.report.test.ts', '--reporter=verbose'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, FRIEND_SMOKE: '1' },
});
process.exit(r.status ?? 1);
