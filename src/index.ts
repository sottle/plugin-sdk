/**
 * TypeScript-only contract for Sottle Source Plugins.
 *
 * Plugins NEVER bundle any runtime code from this package: Sottle injects the
 * runtime host (`plugin-runner.mjs`) automatically when executing a plugin's
 * default export `{ validate, sync, resolve }`.
 */

export type PluginErrorCode =
  | "auth_invalid"
  | "rate_limit"
  | "not_found"
  | "network"
  | "config_invalid"
  | "internal";

export type PluginFailFn = (
  code: PluginErrorCode,
  message: string,
  options?: { retryable?: boolean }
) => never;

export interface PluginMetadataField {
  label: string;
  value: string;
  url?: string;
}

export interface PluginItemAction {
  label: string;
  kind: "openURL" | "revealPath" | "copyText";
  target: string;
}

export interface NormalizedItem {
  sourceId: string;
  identifier: string;
  url: string;
  title: string;
  description?: string;
  author?: string;
  primaryLanguage?: string;
  popularityScore?: number;
  savedAt: string;
  rawContent?: string;
  contentFormat?: "markdown" | "html";
  coverImageUrl?: string;
  tags?: string[];
  fields?: PluginMetadataField[];
  actions?: PluginItemAction[];
}

export interface ProgressPayload {
  completed: number;
  total?: number;
  message: string;
}

export interface ValidateContext<TConfig, TSecrets> {
  config: TConfig;
  secrets: TSecrets;
  signal: AbortSignal;
  log: (message: string) => void;
  fail: PluginFailFn;
}

export interface SyncContext<TConfig, TSecrets> {
  config: TConfig;
  secrets: TSecrets;
  cursor: string | null;
  mode: "incremental" | "full";
  signal: AbortSignal;
  emit: (items: NormalizedItem[]) => void;
  remove: (sourceIds: string[]) => void;
  progress: (payload: ProgressPayload) => void;
  log: (message: string) => void;
  fail: PluginFailFn;
}

export interface ResolveContext<TConfig, TSecrets> {
  config: TConfig;
  secrets: TSecrets;
  sourceId: string;
  signal: AbortSignal;
  log: (message: string) => void;
  fail: PluginFailFn;
}

export interface SottleSourcePlugin<
  TConfig = Record<string, unknown>,
  TSecrets = Record<string, string>,
> {
  validate(ctx: ValidateContext<TConfig, TSecrets>): Promise<{ summary: string }>;
  sync(ctx: SyncContext<TConfig, TSecrets>): Promise<{ cursor?: string | null }>;
  resolve?(ctx: ResolveContext<TConfig, TSecrets>): Promise<Partial<NormalizedItem> | null>;
}
