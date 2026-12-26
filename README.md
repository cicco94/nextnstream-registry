# nextnstream-registry

The **service that puts NextNStream together**: the list of the micro-frontends the
[shell](https://github.com/cicco94/nextnstream-shell) loads at runtime, with where each one lives and how it
appears in the menu.

It plays the role that service discovery (Eureka, Consul) plays for backend microservices, but as a
**static JSON file** served by a CDN:

- **fast**: the shell reads it before showing the first page, so it must answer in milliseconds;
  no server, no cold start, no database;
- **safe**: what the shell loads is JavaScript that runs on nextnstream.web.app. Changes go through a
  pull request and CI, nobody can change it with an API call; rolling back is a `git revert` + deploy;
- **independent**: adding, moving or removing a micro-frontend doesn't require rebuilding the shell.

| | |
|---|---|
| Live registry | https://nextnstream-registry.web.app/registry.json |
| JSON Schema | https://nextnstream-registry.web.app/registry.schema.json |

## The micro-frontends

| Name | Repository | Path in the shell | remoteEntry |
|---|---|---|---|
| `score-manager` | [nextnstream-mfe-score-manager](https://github.com/cicco94/nextnstream-mfe-score-manager) | `/score-manager` | https://nextnstream-mfe-score-manager.web.app/remoteEntry.json |
| `observability` | [nextnstream-mfe-observability](https://github.com/cicco94/nextnstream-mfe-observability) | `/observability` | https://nextnstream-mfe-observability.web.app/remoteEntry.json |
| `contacts` | [nextnstream-mfe-contacts](https://github.com/cicco94/nextnstream-mfe-contacts) | `/contacts` | https://nextnstream-mfe-contacts.web.app/remoteEntry.json |

## How it works

```
1. browser ─▶ nextnstream.web.app            (shell: index.html + main.js)
2. shell   ─▶ nextnstream-registry.web.app/registry.json
3. shell   ─▶ initFederation(name → remoteEntry) + menu and routes from the registry
4. user opens /contacts
           ─▶ nextnstream-mfe-contacts.web.app/remoteEntry.json + its chunks
           ─▶ CONTACTS_ROUTES rendered inside the shell layout
```

Each entry of `public/registry.json`:

| Field | Meaning | Example |
|---|---|---|
| `name` | Native Federation name (`name` in the remote's `federation.config.mjs`) | `contacts` |
| `path` | URL path inside the shell | `contacts` → `/contacts` |
| `label`, `icon` | menu entry | `Contacts`, `✉️` |
| `title` | browser tab title, until the page is listed in the shell's `src/app/seo-pages.json` (all the SEO is there) | `Contacts · NextNStream` |
| `remoteEntry` | https URL of the remote's `remoteEntry.json` | |
| `exposedModule` | key in `exposes` of the remote | `./routes` |
| `exportName` | exported `Routes` array in that module | `CONTACTS_ROUTES` |

The order of the array is the order of the menu. Editors that understand JSON Schema (VS Code, IntelliJ)
autocomplete and check the file thanks to `"$schema": "./registry.schema.json"`.

## Requirements

- Node.js 24 LTS (no `npm install` needed: the project has no dependencies)
- Firebase CLI to deploy: `npm install -g firebase-tools` then `firebase login`

## Commands

```bash
npm test             # unit tests of the validator (node --test)
npm run validate     # checks public/registry.json (fields, https, duplicates, reserved paths)
npm run check-urls   # + downloads every remoteEntry.json (name and exposed module must match)
npm run deploy       # check-urls, then firebase deploy --only hosting
```

From PowerShell, `.\deploy.ps1` does the same with more checks: it creates the Firebase site the first time,
runs the tests and `check-urls`, deploys, then verifies that the live `registry.json` is exactly
`public/registry.json` and has the CORS header the shell needs (`-SkipTests` skips the tests).

## Common tasks

**Add a micro-frontend**

1. Create and deploy it (copy one of the `nextnstream-mfe-*` repositories, see their README).
2. Add an entry to `public/registry.json`, open a pull request (CI validates it).
3. After the merge: `.\deploy.ps1` (or `npm run deploy`). The new page appears in the menu at the next page load,
   without touching the shell.

**Move a micro-frontend** (new hosting, new URL): change its `remoteEntry`, deploy.

**Try a new version** of a micro-frontend: deploy it to a Firebase preview channel, put the preview
URL in `remoteEntry` on a branch and test it with the shell running locally (`public/registry.local.json`
in the shell), or deploy the registry to a preview channel too:
`firebase hosting:channel:deploy try-v2`.

**Remove a micro-frontend**: delete its entry and deploy. Old links to its path go back to the home page.

**Roll back**: `git revert` the change and `npm run deploy`, or Firebase console → Hosting →
`nextnstream-registry` → release history → *Rollback*.

## Deploy

One time only:

```bash
firebase login
firebase hosting:sites:create nextnstream-registry --project score-manager-516407
```

Then `.\deploy.ps1` (or `npm run deploy`). The file is served with `Cache-Control: no-cache` and
`Access-Control-Allow-Origin: *`, so the shell always gets the latest version.

## What happens if the registry is down?

The shell waits at most 5 seconds, then starts **without** the micro-frontends: home, privacy and
the layout still work, and the error is logged in the browser console.

## Project structure

```
nextnstream-registry/
├── public/
│   ├── registry.json          THE registry (what gets deployed)
│   └── registry.schema.json   JSON Schema (editor autocomplete + documentation)
├── scripts/
│   ├── validate.mjs           validation + --check-urls, no dependencies
│   └── validate.test.mjs      tests (node --test)
├── deploy.ps1                 checks + deploy + live checks (PowerShell)
├── firebase.json / .firebaserc   Firebase Hosting site nextnstream-registry
└── .github/workflows/tests.yml   CI: tests + validation on every push and pull request
```
