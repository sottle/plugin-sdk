# `@sottle/plugin-sdk`

Zero-runtime TypeScript types and contract definitions for building hot-pluggable **Sottle Source Plugins**.

> **Zero bytes bundled**: `@sottle/plugin-sdk` is a `devDependencies`-only types package. Sottle ships the built-in `plugin-runner.mjs` host inside `Sottle.app` and injects `emit`, `remove`, `progress`, `log`, `fail`, and `signal` at runtime.

## Install

```bash
bun add -d @sottle/plugin-sdk
# or
npm install -D @sottle/plugin-sdk
```

## Documentation

- [Source Plugin Developer Guide](./docs/plugin-developer-guide.md)
- Official reference plugins & community registry: [sottle/plugins](https://github.com/sottle/plugins)
