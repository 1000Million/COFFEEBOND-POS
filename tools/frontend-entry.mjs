import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const locations = {
  staff: 'releases/pos-20261202-staff-recovery/staff',
  customer: 'releases/ordering-20261104-7282dc18c8094d1c/customer',
};
const [action, surface, ...args] = process.argv.slice(2);
if (action === 'publish') {
  console.error('Use the reviewed Hosting release procedure with a qualified artifact and explicit deployment approval.');
  process.exit(1);
}
if (!Object.hasOwn(locations, surface) || !['dev', 'build'].includes(action) || args.length) {
  console.error('Use npm run dev:staff, dev:customer, build:staff or build:customer.');
  process.exit(1);
}
const source = join(root, locations[surface]);
const vite = join(source, 'node_modules/vite/bin/vite.js');
if (!existsSync(vite)) {
  console.error(`Run npm ci --prefix ${locations[surface]} first.`);
  process.exit(1);
}
const env = { ...process.env };
if (action === 'dev') {
  for (const key of Object.keys(env)) if (key.startsWith('VITE_')) delete env[key];
  const project = 'demo-coffee-bond-offline';
  Object.assign(env, {
    VITE_FIREBASE_PROJECT_ID: project,
    VITE_FIREBASE_API_KEY: 'local-emulator-api-key',
    VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789',
    VITE_FIREBASE_APP_ID: '1:123456789:web:local',
    VITE_FIREBASE_STORAGE_BUCKET: project + '.appspot.com',
    VITE_FIREBASE_FUNCTIONS_REGION: 'us-central1',
    VITE_USE_FIREBASE_EMULATORS: 'true',
    VITE_OFFLINE_LOCAL_ONLY: 'true',
    VITE_OFFLINE_RELEASE: 'development',
    VITE_TILL_RECOVERY_ONLY: 'false',
    VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9099',
    VITE_FIREBASE_FIRESTORE_EMULATOR_HOST: '127.0.0.1',
    VITE_FIREBASE_FIRESTORE_EMULATOR_PORT: '8080',
    VITE_FIREBASE_FUNCTIONS_EMULATOR_HOST: '127.0.0.1',
    VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT: '5001',
    VITE_FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1',
    VITE_FIREBASE_STORAGE_EMULATOR_PORT: '9199',
  });
}
const config = surface === 'customer' ? ['--config', 'vite.customer.config.ts'] : [];
let command = [vite, ...(action === 'build' ? ['build'] : ['--host', '127.0.0.1', '--strictPort', ...(surface === 'customer' ? ['--mode', 'customer-preview'] : [])]), ...config];
if (surface === 'staff' && action === 'build') {
  const released = resolve(source, '..');
  mkdirSync(join(released, 'evidence'), { recursive: true });
  command = [join(released, 'tools/build-general-staff.mjs'), 'candidate'];
}
const result = spawnSync(process.execPath, command, { cwd: source, stdio: 'inherit', env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
