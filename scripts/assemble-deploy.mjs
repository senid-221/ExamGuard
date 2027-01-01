import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildMigrationBundle } from './build-migrations.mjs';

const root = process.cwd();
const output = path.join(root, 'dist');
const apiBuild = path.join(root, 'apps', 'api', 'dist');
const apiDependencies = path.join(root, 'apps', 'api', 'node_modules');
const webBuild = path.join(root, 'apps', 'web', 'dist');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

// Keep the compiled Express application and its route modules at the output root.
await cp(apiBuild, output, { recursive: true });
// Hostinger publishes only the configured output directory (dist). Include the
// API workspace's installed dependencies inside that artifact so Node can resolve
// express, dotenv, pg, bcryptjs, and the other runtime packages after publication.
// Without this, the build succeeds but Passenger starts dist/server.js without the
// workspace-level node_modules tree and returns HTTP 502 (ERR_MODULE_NOT_FOUND).
await cp(apiDependencies, path.join(output, 'node_modules'), {
  recursive: true,
  force: true
});
// Mark the assembled runtime bundle as ESM so Node can load the compiled API
// without reparsing each route module or emitting MODULE_TYPELESS_PACKAGE_JSON.
await writeFile(
  path.join(output, 'package.json'),
  JSON.stringify({ type: 'module' }, null, 2) + '\n',
  'utf8'
);
// Serve the Vite frontend from the public directory beside server.js.
await cp(webBuild, path.join(output, 'public'), { recursive: true });

// Ship the non-secret Windows kiosk bootstrap files with the web application.
const kioskDownloads = path.join(output, 'public', 'downloads', 'examguard-kiosk');
await cp(path.join(root, 'windows-kiosk'), kioskDownloads, { recursive: true });
await import('./build-kiosk-installer.mjs');

// Ship the schema, canonical migration manifest, original SQL files, and a single
// deterministic SQL bundle in the Hostinger deployment artifact.
await cp(path.join(root, 'database'), path.join(output, 'database'), { recursive: true });
const migrationBundle = await buildMigrationBundle(path.join(output, 'database'));
console.log('Deployment migration bundle includes ' + migrationBundle.migrationCount + ' ordered migrations.');

console.log('Deployment bundle assembled at dist/ (API entry + runtime dependencies + public frontend + Windows kiosk setup + database migrations).');
