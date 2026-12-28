/**
 * VBStore — unified client-side storage for Vanilla Breeze components.
 *
 * Static async API over a pluggable backend. Default backend is localStorage.
 * Keys are namespaced (`vb:{namespace}:{key}`); values are wrapped in an
 * envelope `{ data, timestamp }` so `get()` can enforce expiry via maxAge.
 *
 * Async (await) even though localStorage is synchronous — this lets the
 * backend swap to IndexedDB or a network store later without touching
 * component code.
 *
 * @example
 *   import { VBStore } from './lib/vb-store.js';
 *
 *   await VBStore.set('notifications', 'dismissed-v3', { by: 'user' });
 *   const val = await VBStore.get('notifications', 'dismissed-v3');
 *   const fresh = await VBStore.get('consent', 'banner', { maxAge: 365 * 86400_000 });
 *   await VBStore.clear('notifications');
 *   await VBStore.clearAll();
 *
 * Spec: admin/plans/april13-plan/vb-store.md
 */

const PREFIX = 'vb:';

/** @typedef {{ data: unknown, timestamp: number }} Envelope */

/**
 * @typedef {object} Backend
 * @property {(key: string) => Promise<string | null>} getRaw
 * @property {(key: string, value: string) => Promise<void>} setRaw
 * @property {(key: string) => Promise<void>} removeRaw
 * @property {(prefix: string) => Promise<string[]>} keys
 * @property {boolean} [persistent]
 */

/** @returns {Backend} */
function createMemoryBackend() {
  /** @type {Map<string, string>} */
  const mem = new Map();
  return {
    persistent: false,
    async getRaw(key) {
      return mem.has(key) ? (mem.get(key) ?? null) : null;
    },
    async setRaw(key, value) {
      mem.set(key, value);
    },
    async removeRaw(key) {
      mem.delete(key);
    },
    async keys(prefix) {
      return [...mem.keys()].filter((k) => k.startsWith(prefix));
    },
  };
}

/** @returns {Backend} */
function createLocalStorageBackend() {
  /** @type {Storage | undefined} */
  let storage;
  try {
    storage = globalThis.localStorage;
    // Probe access — sandboxed iframes and strict privacy modes can throw
    // SecurityError either on the getter or on the first method call.
    if (storage) storage.getItem(`${PREFIX}__probe__`);
  } catch {
    return createMemoryBackend();
  }
  if (!storage) {
    return createMemoryBackend();
  }

  /** @type {Map<string, string>} */
  const fallback = new Map();
  const store = storage;
  return {
    persistent: true,
    async getRaw(key) {
      try {
        const val = store.getItem(key);
        return val !== null ? val : (fallback.get(key) ?? null);
      } catch {
        return fallback.get(key) ?? null;
      }
    },
    async setRaw(key, value) {
      try {
        store.setItem(key, value);
        fallback.delete(key);
      } catch {
        fallback.set(key, value);
      }
    },
    async removeRaw(key) {
      fallback.delete(key);
      try {
        store.removeItem(key);
      } catch {
        /* ignore */
      }
    },
    async keys(prefix) {
      /** @type {Set<string>} */
      const seen = new Set();
      try {
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && k.startsWith(prefix)) seen.add(k);
        }
      } catch {
        /* fall through to in-memory keys */
      }
      for (const k of fallback.keys()) {
        if (k.startsWith(prefix)) seen.add(k);
      }
      return [...seen];
    },
  };
}

/**
 * The backend lives on globalThis so every bundled copy of this module
 * (autoloaded component chunks carry their own) shares one store.
 */
const BACKEND_KEY = '__vbStoreBackend';
/** @type {any} */
const g = globalThis;

/** @returns {Backend} */
function getBackend() {
  if (!g[BACKEND_KEY]) g[BACKEND_KEY] = createLocalStorageBackend();
  return g[BACKEND_KEY];
}

function fullKey(namespace, key) {
  if (typeof namespace !== 'string' || !namespace) {
    throw new TypeError('VBStore: namespace must be a non-empty string');
  }
  if (typeof key !== 'string' || !key) {
    throw new TypeError('VBStore: key must be a non-empty string');
  }
  return `${PREFIX}${namespace}:${key}`;
}

function namespacePrefix(namespace) {
  if (typeof namespace !== 'string' || !namespace) {
    throw new TypeError('VBStore: namespace must be a non-empty string');
  }
  return `${PREFIX}${namespace}:`;
}

/**
 * @param {string} raw
 * @returns {Envelope | null}
 */
function parseEnvelope(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.timestamp === 'number') {
      return /** @type {Envelope} */ (parsed);
    }
  } catch {
    /* fall through to null */
  }
  return null;
}

export const VBStore = {
  /**
   * True when the active backend persists across page loads (false when
   * falling back to the in-memory backend because localStorage is blocked
   * or unavailable).
   * @returns {boolean}
   */
  get isPersistent() {
    return getBackend().persistent !== false;
  },

  /**
   * Swap the backend. Testing helper; not intended for normal use.
   * Pass `null` to reset to the default localStorage backend.
   * @param {{ backend?: Backend | null }} [config]
   */
  configure(config = {}) {
    g[BACKEND_KEY] = config.backend ?? null;
  },

  /**
   * Persist a value under `namespace:key`. Always stamps a timestamp.
   * @param {string} namespace
   * @param {string} key
   * @param {unknown} value
   */
  async set(namespace, key, value) {
    /** @type {Envelope} */
    const envelope = { data: value, timestamp: Date.now() };
    await getBackend().setRaw(fullKey(namespace, key), JSON.stringify(envelope));
  },

  /**
   * Read a value under `namespace:key`. Returns `null` if missing, unparseable,
   * or older than `options.maxAge` milliseconds.
   * @param {string} namespace
   * @param {string} key
   * @param {{ maxAge?: number }} [options]
   * @returns {Promise<unknown | null>}
   */
  async get(namespace, key, options) {
    const raw = await getBackend().getRaw(fullKey(namespace, key));
    if (raw == null) return null;
    const envelope = parseEnvelope(raw);
    if (!envelope) return null;
    if (options?.maxAge != null && Date.now() - envelope.timestamp > options.maxAge) {
      return null;
    }
    return envelope.data;
  },

  /**
   * Delete a single key.
   * @param {string} namespace
   * @param {string} key
   */
  async remove(namespace, key) {
    await getBackend().removeRaw(fullKey(namespace, key));
  },

  /**
   * List every `{ key, data, timestamp }` entry in a namespace.
   * Unparseable entries are skipped silently.
   * @param {string} namespace
   * @returns {Promise<Array<{ key: string, data: unknown, timestamp: number }>>}
   */
  async list(namespace) {
    const prefix = namespacePrefix(namespace);
    const keys = await getBackend().keys(prefix);
    const out = [];
    for (const full of keys) {
      const raw = await getBackend().getRaw(full);
      if (raw == null) continue;
      const env = parseEnvelope(raw);
      if (!env) continue;
      out.push({ key: full.slice(prefix.length), data: env.data, timestamp: env.timestamp });
    }
    return out;
  },

  /**
   * Remove every key under a namespace.
   * @param {string} namespace
   */
  async clear(namespace) {
    const prefix = namespacePrefix(namespace);
    const keys = await getBackend().keys(prefix);
    for (const k of keys) await getBackend().removeRaw(k);
  },

  /** Remove every `vb:*` key. Leaves unrelated storage alone. */
  async clearAll() {
    const keys = await getBackend().keys(PREFIX);
    for (const k of keys) await getBackend().removeRaw(k);
  },

  /**
   * Persist many entries under the same namespace.
   * @param {string} namespace
   * @param {Array<[string, unknown]>} entries
   */
  async setMany(namespace, entries) {
    for (const [key, value] of entries) {
      await VBStore.set(namespace, key, value);
    }
  },
};

// Public entry point for sites: window.VB.store (vb.js keeps it when it
// installs the effects runtime on window.VB).
if (typeof window !== 'undefined') {
  const ns = /** @type {any} */ (window).VB ?? (/** @type {any} */ (window).VB = {});
  ns.store ??= VBStore;
}
