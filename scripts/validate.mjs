// Validates public/registry.json before it is deployed (run by CI and by `npm run deploy`).
// No dependencies on purpose: the rules mirror public/registry.schema.json plus a few cross-entry checks.
//
//   node scripts/validate.mjs                 check the file
//   node scripts/validate.mjs --check-urls    also download every remoteEntry.json (needs the remotes online)
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** Paths that belong to the shell itself and can't be used by a micro-frontend. */
export const RESERVED_PATHS = ['privacy'];

const KEBAB = /^[a-z][a-z0-9-]*$/;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const REQUIRED = ['name', 'path', 'label', 'icon', 'title', 'remoteEntry', 'exposedModule', 'exportName'];
const ALLOWED = new Set([...REQUIRED, 'description']);

/** Returns the list of problems found (empty = valid). */
export function validateRegistry(registry) {
  const errors = [];
  if (registry === null || typeof registry !== 'object' || !Array.isArray(registry.microFrontends)) {
    return ['the file must be an object with a "microFrontends" array'];
  }
  const names = new Set();
  const paths = new Set();
  registry.microFrontends.forEach((mfe, i) => {
    const at = `microFrontends[${i}]${mfe && typeof mfe.name === 'string' ? ` (${mfe.name})` : ''}`;
    if (mfe === null || typeof mfe !== 'object') {
      errors.push(`${at}: must be an object`);
      return;
    }
    for (const key of REQUIRED) {
      if (typeof mfe[key] !== 'string' || mfe[key].trim() === '') errors.push(`${at}: "${key}" is required`);
    }
    for (const key of Object.keys(mfe)) {
      if (!ALLOWED.has(key)) errors.push(`${at}: unknown property "${key}"`);
    }
    if (mfe.description !== undefined && typeof mfe.description !== 'string') errors.push(`${at}: "description" must be a string`);
    if (typeof mfe.name === 'string' && !KEBAB.test(mfe.name)) errors.push(`${at}: "name" must be kebab-case`);
    if (typeof mfe.path === 'string' && !KEBAB.test(mfe.path)) errors.push(`${at}: "path" must be kebab-case, without slashes`);
    if (RESERVED_PATHS.includes(mfe.path)) errors.push(`${at}: "path" "${mfe.path}" is used by the shell`);
    if (typeof mfe.exposedModule === 'string' && !mfe.exposedModule.startsWith('./')) errors.push(`${at}: "exposedModule" must start with ./`);
    if (typeof mfe.exportName === 'string' && !IDENTIFIER.test(mfe.exportName)) errors.push(`${at}: "exportName" must be a JavaScript identifier`);
    if (typeof mfe.remoteEntry === 'string') {
      let url;
      try {
        url = new URL(mfe.remoteEntry);
      } catch {
        errors.push(`${at}: "remoteEntry" is not a valid URL`);
      }
      if (url && url.protocol !== 'https:') errors.push(`${at}: "remoteEntry" must use https`);
      if (url && !url.pathname.endsWith('/remoteEntry.json')) errors.push(`${at}: "remoteEntry" must point to a remoteEntry.json`);
    }
    if (names.has(mfe.name)) errors.push(`${at}: duplicate name "${mfe.name}"`);
    if (paths.has(mfe.path)) errors.push(`${at}: duplicate path "${mfe.path}"`);
    names.add(mfe.name);
    paths.add(mfe.path);
  });
  return errors;
}

/** Downloads every remoteEntry.json: catches typos in URLs and remotes that were never deployed. */
export async function checkUrls(registry, fetchFn = fetch) {
  const errors = [];
  for (const mfe of registry.microFrontends) {
    try {
      const response = await fetchFn(mfe.remoteEntry);
      if (!response.ok) {
        errors.push(`${mfe.name}: ${mfe.remoteEntry} → HTTP ${response.status}`);
        continue;
      }
      const entry = await response.json();
      if (entry.name !== mfe.name) errors.push(`${mfe.name}: remoteEntry.json declares name "${entry.name}"`);
      if (!entry.exposes?.some((e) => e.key === mfe.exposedModule)) {
        errors.push(`${mfe.name}: remoteEntry.json does not expose "${mfe.exposedModule}"`);
      }
    } catch (err) {
      errors.push(`${mfe.name}: ${mfe.remoteEntry} → ${err.message}`);
    }
  }
  return errors;
}

async function main() {
  const file = new URL('../public/registry.json', import.meta.url);
  let registry;
  try {
    registry = JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    console.error(`✗ public/registry.json can't be read: ${err.message}`);
    process.exit(1);
  }
  const errors = validateRegistry(registry);
  if (errors.length === 0 && process.argv.includes('--check-urls')) errors.push(...(await checkUrls(registry)));
  if (errors.length > 0) {
    console.error(`✗ public/registry.json has ${errors.length} problem(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`✓ public/registry.json is valid: ${registry.microFrontends.map((m) => m.name).join(', ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
