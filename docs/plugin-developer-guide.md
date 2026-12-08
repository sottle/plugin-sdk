# Sottle Source Plugin Developer Guide

> **Audience**: Plugin authors building custom inspiration & knowledge sources for Sottle (e.g., Notion, Feishu, Raindrop, Are.na, Readwise, Flomo, Linear, Apple Notes).  
> **Stack**: TypeScript / JavaScript → bundled to a single ESM file (`dist/index.mjs`), executed locally by Sottle on Node 20+ / Bun.

---

## 1. Mental Model: What a Plugin Does (and Doesn't Do)

As a plugin author, you write **one stateless TypeScript module** that fetches items from your source and hands normalized records to Sottle.

**You own:**
- Declaring your source metadata, permissions, and settings fields in `manifest.json`
- Validating user credentials or local paths (`validate`)
- Fetching & normalizing items + returning an incremental `cursor` (`sync`)
- Optionally fetching full content on demand (`resolve`)

**Sottle handles automatically:**
- Native macOS Settings form generation & local protected secret storage
- SQLite storage, deduplication, FTS5 full-text search, local vector embeddings
- Background L2 AI curation, automatic Topic clustering, Discover / Pair / Boards / `sottle-mcp`
- Offline Markdown/HTML rendering (Shiki code highlighting, tables, KaTeX)
- Hot-reloading without restarting Sottle

---

## 2. Quick Start (5 Minutes)

### 2.1 Minimal Project Layout

```text
sottle-source-raindrop/
├── manifest.json          # Plugin declaration & declarative settings schema
├── icon.png               # Optional 64×64 icon (or use SF Symbol in manifest)
├── package.json
├── tsconfig.json
├── src/
│   └── index.ts           # Your plugin logic
└── dist/
    └── index.mjs          # Single-file bundle read by Sottle
```

### 2.2 `package.json`

```json
{
  "name": "sottle-source-raindrop",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc --noEmit",
    "build": "bun build src/index.ts --target=node --format=esm --outfile dist/index.mjs",
    "dev": "bun build src/index.ts --target=node --format=esm --watch --outfile dist/index.mjs"
  },
  "devDependencies": {
    "@sottle/plugin-sdk": "^0.1.0",
    "typescript": "^5.8.0"
  }
}
```

> **Note**: `@sottle/plugin-sdk` is TypeScript types-only (`devDependencies`). Zero SDK runtime code is ever bundled into your plugin — Sottle ships a single built-in `plugin-runner.mjs` inside `Sottle.app` that imports your default export and injects `emit`, `remove`, `progress`, `log`, `fail`, and `signal` at runtime.

### 2.3 `manifest.json`

```json
{
  "schemaVersion": 1,
  "id": "community.raindrop",
  "sourceType": "raindrop",
  "name": "Raindrop",
  "shortBadge": "RD",
  "version": "0.1.0",
  "description": "Sync bookmarks, highlights, and tags from Raindrop.io.",
  "author": "your-github-handle",
  "homepage": "https://github.com/you/sottle-source-raindrop",
  "icon": {
    "sfSymbol": "bookmark",
    "file": "icon.png"
  },
  "runtime": {
    "entry": "dist/index.mjs",
    "minNodeVersion": "20"
  },
  "capabilities": {
    "discoverable": true,
    "pairable": true,
    "contentFormat": "markdown",
    "curationLens": "article",
    "supportsIncremental": true,
    "supportsResolve": false,
    "supportsDelete": false
  },
  "permissions": {
    "filesystem": [],
    "network": ["api.raindrop.io"]
  },
  "configSchema": [
    {
      "key": "apiToken",
      "label": "Test Token",
      "type": "secret",
      "required": true,
      "help": "Create a Test Token at app.raindrop.io/settings/integrations."
    },
    {
      "key": "collectionId",
      "label": "Collection ID",
      "type": "string",
      "default": "0",
      "help": "Use 0 to sync all bookmarks."
    }
  ]
}
```

### 2.4 `src/index.ts`

```ts
import type { SottleSourcePlugin } from "@sottle/plugin-sdk";

interface Config {
  collectionId: string;
}

interface Secrets {
  apiToken: string;
}

const plugin: SottleSourcePlugin<Config, Secrets> = {
  async validate({ secrets, signal, fail }) {
    const res = await fetch("https://api.raindrop.io/rest/v1/user", {
      headers: { Authorization: `Bearer ${secrets.apiToken}` },
      signal,
    });
    if (res.status === 401) {
      fail("auth_invalid", "Raindrop token is invalid or expired.");
    }
    if (!res.ok) {
      fail("network", `Raindrop API returned HTTP ${res.status}`, { retryable: true });
    }
    const data = (await res.json()) as { user?: { fullName?: string } };
    return { summary: `Connected as ${data.user?.fullName ?? "Raindrop user"}` };
  },

  async sync({ config, secrets, cursor, mode, signal, emit, progress, log, fail }) {
    const since = mode === "full" ? null : cursor;
    const colId = config.collectionId || "0";
    let page = 0;
    let totalSynced = 0;
    let newestIso = since ?? "";

    while (true) {
      const url = `https://api.raindrop.io/rest/v1/raindrops/${encodeURIComponent(colId)}?perpage=50&page=${page}&sort=-created`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${secrets.apiToken}` },
        signal,
      });
      if (res.status === 429) {
        fail("rate_limit", "Raindrop rate limit reached. Try again shortly.", { retryable: true });
      }
      if (!res.ok) {
        fail("network", `HTTP ${res.status} fetching page ${page}`, { retryable: true });
      }

      const data = (await res.json()) as { items: any[]; count?: number };
      if (!data.items?.length) break;

      const batch = [];
      let reachedCursor = false;

      for (const r of data.items) {
        const created = r.created || new Date().toISOString();
        if (since && created <= since) {
          reachedCursor = true;
          break;
        }
        if (created > newestIso) newestIso = created;

        batch.push({
          sourceId: String(r._id),
          identifier: r.domain || `raindrop:${r._id}`,
          url: r.link,
          title: r.title || r.link,
          description: r.excerpt || undefined,
          savedAt: created,
          rawContent: [r.excerpt, r.note].filter(Boolean).join("\n\n") || undefined,
          contentFormat: "markdown" as const,
          coverImageUrl: r.cover || undefined,
          tags: Array.isArray(r.tags) ? r.tags : [],
          fields: [
            ...(r.domain ? [{ label: "Domain", value: r.domain }] : []),
            { label: "Type", value: r.type || "link" },
          ],
          actions: [
            { label: "Open Link ↗", kind: "openURL" as const, target: r.link },
          ],
        });
      }

      if (batch.length > 0) {
        emit(batch);
        totalSynced += batch.length;
      }

      progress({
        completed: totalSynced,
        total: data.count,
        message: `Synced ${totalSynced} bookmarks…`,
      });

      if (reachedCursor || data.items.length < 50) break;
      page += 1;
      log(`Fetched page ${page}`);
    }

    return { cursor: newestIso || cursor || new Date().toISOString() };
  },
};

export default plugin;
```

---

## 3. Runtime Injection & Type Contract (`@sottle/plugin-sdk`)

Sottle ships a single built-in runtime host (`Sottle.app/Contents/Resources/plugin-runner.mjs`) and executes:

```bash
node <Sottle.app>/Contents/Resources/plugin-runner.mjs <your-plugin>/dist/index.mjs
```

`plugin-runner.mjs` reads the request from `stdin`, dynamically imports your `default` export, injects `emit`, `remove`, `progress`, `log`, `fail`, and `signal`, and streams NDJSON back to Sottle.

See [`src/index.ts`](../src/index.ts) for the complete `SottleSourcePlugin`, `NormalizedItem`, `PluginMetadataField`, and `PluginItemAction` TypeScript definitions.

---

## 4. Local Development & Hot-Reload Inside Sottle

1. Run `bun run dev` in your plugin folder to watch-bundle `dist/index.mjs`.
2. Open **Sottle → Settings → Plugins → Marketplace → Load Local Folder…** and pick your plugin directory.
3. Every **Test Connection** or **Sync Now** spawns a fresh subprocess, so edits take effect immediately with zero app restart.

---

## 5. Packaging & Submitting to `sottle/plugins`

Ensure your bundle has **zero external `node_modules`**:

```bash
bun run typecheck
bun run build
mkdir -p release && cp manifest.json release/ && cp -R dist release/
[ -f icon.png ] && cp icon.png release/
cd release && zip -r ../sottle-source-raindrop-0.1.0.zip .
shasum -a 256 ../sottle-source-raindrop-0.1.0.zip
```

Upload the ZIP to a tagged GitHub Release on your plugin repository, then open a PR to **[`sottle/plugins`](https://github.com/sottle/plugins)** adding `registry/plugins/<your-plugin-id>.json`.
