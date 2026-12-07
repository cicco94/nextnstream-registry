import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkUrls, validateRegistry } from './validate.mjs';

const valid = () => ({
  microFrontends: [
    {
      name: 'contacts',
      path: 'contacts',
      label: 'Contacts',
      icon: '✉️',
      title: 'Contacts · NextNStream',
      remoteEntry: 'https://nextnstream-mfe-contacts.web.app/remoteEntry.json',
      exposedModule: './routes',
      exportName: 'CONTACTS_ROUTES',
    },
  ],
});

test('the committed registry is valid', async () => {
  const registry = JSON.parse(await readFile(new URL('../public/registry.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateRegistry(registry), []);
});

test('accepts a minimal valid registry', () => {
  assert.deepEqual(validateRegistry(valid()), []);
});

test('rejects a file without the microFrontends array', () => {
  assert.equal(validateRegistry({}).length, 1);
  assert.equal(validateRegistry(null).length, 1);
});

test('requires every field', () => {
  const registry = valid();
  delete registry.microFrontends[0].exportName;
  assert.match(validateRegistry(registry)[0], /"exportName" is required/);
});

test('rejects http URLs and URLs that are not a remoteEntry.json', () => {
  const registry = valid();
  registry.microFrontends[0].remoteEntry = 'http://example.com/remoteEntry.json';
  assert.match(validateRegistry(registry).join(), /must use https/);
  registry.microFrontends[0].remoteEntry = 'https://example.com/main.js';
  assert.match(validateRegistry(registry).join(), /must point to a remoteEntry.json/);
});

test('rejects duplicate names and paths, and the shell paths', () => {
  const registry = valid();
  registry.microFrontends.push({ ...registry.microFrontends[0] });
  const errors = validateRegistry(registry).join();
  assert.match(errors, /duplicate name/);
  assert.match(errors, /duplicate path/);

  const reserved = valid();
  reserved.microFrontends[0].path = 'privacy';
  assert.match(validateRegistry(reserved).join(), /used by the shell/);
});

test('rejects unknown properties (typos)', () => {
  const registry = valid();
  registry.microFrontends[0].remoteEnty = 'x';
  assert.match(validateRegistry(registry).join(), /unknown property "remoteEnty"/);
});

test('--check-urls: the remoteEntry.json must exist, have the right name and expose the module', async () => {
  const registry = valid();
  const ok = async () => ({ ok: true, json: async () => ({ name: 'contacts', exposes: [{ key: './routes' }] }) });
  assert.deepEqual(await checkUrls(registry, ok), []);

  const notFound = async () => ({ ok: false, status: 404 });
  assert.match((await checkUrls(registry, notFound))[0], /HTTP 404/);

  const wrong = async () => ({ ok: true, json: async () => ({ name: 'other', exposes: [] }) });
  assert.equal((await checkUrls(registry, wrong)).length, 2);
});
