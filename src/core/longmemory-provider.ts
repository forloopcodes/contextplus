// Optional LongMemory provider adapter with lazy native package loading
// FEATURE: Memory Provider — opt-in LongMemory integration behind existing abstractions

export interface LongMemoryIngestInput {
  user_id: string;
  text: string;
}

export interface LongMemoryRecallInput {
  text: string;
  mode?: string;
}

export interface LongMemoryRecallItem {
  node?: {
    id?: string;
    content?: { raw?: string; canonical?: string; summary?: string };
    temporal?: { recorded_at?: number; observed_at?: number };
    vectors?: { semantic?: number[] };
  };
  score?: number;
  [key: string]: unknown;
}

export interface LongMemoryRecallResult {
  items?: LongMemoryRecallItem[];
  [key: string]: unknown;
}

export interface LongMemoryClient {
  ingest(input: LongMemoryIngestInput): Promise<unknown>;
  recall(input: LongMemoryRecallInput): Promise<LongMemoryRecallResult>;
  close(): Promise<void>;
}

export interface LongMemoryProviderOptions {
  store?: string;
  dbPath?: string;
  tenantId?: string;
  userId?: string;
  env?: Record<string, string | undefined>;
}

export interface ResolvedLongMemoryOptions {
  store?: string;
  dbPath?: string;
  tenantId?: string;
  userId?: string;
}

interface LongMemoryModule {
  createMemory?: (options?: Record<string, unknown>) => Promise<LongMemoryClient>;
  create_memory?: (options?: Record<string, unknown>) => Promise<LongMemoryClient>;
}

let sharedProvider: Promise<LongMemoryClient> | null = null;

function readOption(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function isLongMemoryEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = readOption(env.CONTEXTPLUS_MEMORY_PROVIDER ?? env.CONTEXTPLUS_LONGMEMORY)?.toLowerCase();
  return value === "longmemory" || value === "long-memory" || value === "lm" || value === "true" || value === "1";
}

export function resolveLongMemoryOptions(options: LongMemoryProviderOptions = {}): ResolvedLongMemoryOptions {
  const env = options.env ?? process.env;
  return {
    store: readOption(options.store ?? env.CONTEXTPLUS_LONGMEMORY_STORE ?? env.LONGMEMORY_STORE),
    dbPath: readOption(options.dbPath ?? env.CONTEXTPLUS_LONGMEMORY_DB_PATH ?? env.LONGMEMORY_DB_PATH),
    tenantId: readOption(options.tenantId ?? env.CONTEXTPLUS_LONGMEMORY_TENANT_ID ?? env.LONGMEMORY_TENANT_ID),
    userId: readOption(options.userId ?? env.CONTEXTPLUS_LONGMEMORY_USER_ID ?? env.LONGMEMORY_USER_ID),
  };
}

function buildCreateOptions(options: ResolvedLongMemoryOptions): Record<string, unknown> | undefined {
  const createOptions: Record<string, unknown> = {};
  if (options.store) createOptions.store = options.store;
  if (options.dbPath) createOptions.db_path = options.dbPath;
  if (options.tenantId) createOptions.tenant_id = options.tenantId;
  if (options.userId) createOptions.user_id = options.userId;
  return Object.keys(createOptions).length > 0 ? createOptions : undefined;
}

export async function createLongMemoryProvider(options: LongMemoryProviderOptions = {}): Promise<LongMemoryClient> {
  const { createMemory, create_memory } = await import("longmemory") as unknown as LongMemoryModule;
  const factory = createMemory ?? create_memory;
  if (typeof factory !== "function") throw new Error("longmemory package does not export createMemory");
  const memory = await factory(buildCreateOptions(resolveLongMemoryOptions(options)));
  return {
    ingest: (input) => memory.ingest(input),
    recall: (input) => memory.recall(input),
    close: async () => { await memory.close(); },
  };
}

export function getLongMemoryProvider(options: LongMemoryProviderOptions = {}): Promise<LongMemoryClient> {
  if (!sharedProvider) {
    sharedProvider = createLongMemoryProvider(options).catch((error) => {
      sharedProvider = null;
      throw error;
    });
  }
  return sharedProvider;
}

export async function closeLongMemoryProvider(): Promise<void> {
  const pending = sharedProvider;
  sharedProvider = null;
  if (pending) await (await pending).close();
}

export function longMemoryUserId(options: ResolvedLongMemoryOptions = resolveLongMemoryOptions()): string {
  return options.userId ?? "contextplus";
}

export function getLongMemoryRecallItems(result: LongMemoryRecallResult): LongMemoryRecallItem[] {
  return Array.isArray(result.items) ? result.items : [];
}
