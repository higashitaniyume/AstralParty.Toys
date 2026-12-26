/**
 * Structured operational logger for Forge Hiynet UI workflows in AstralParty.Toys.
 * Never pass raw PATs, device codes, or webhook signing secrets in metadata.
 */

export type ForgeLogLevel = 'debug' | 'info' | 'warn' | 'error';

const REDACTED_KEYS = new Set([
  'token',
  'accesstoken',
  'secret',
  'devicecode',
  'password',
  'authorization',
]);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = '[REDACTED]';
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

function emit(level: ForgeLogLevel, event: string, meta?: Record<string, unknown>): void {
  const safe = sanitizeMeta(meta);
  const prefix = `[ForgeUI] ${event}`;
  switch (level) {
    case 'debug':
      if (safe) console.debug(prefix, safe);
      else console.debug(prefix);
      break;
    case 'info':
      if (safe) console.info(prefix, safe);
      else console.info(prefix);
      break;
    case 'warn':
      if (safe) console.warn(prefix, safe);
      else console.warn(prefix);
      break;
    case 'error':
      if (safe) console.error(prefix, safe);
      else console.error(prefix);
      break;
  }
}

export const forgeLogger = {
  debug: (event: string, meta?: Record<string, unknown>) => emit('debug', event, meta),
  info: (event: string, meta?: Record<string, unknown>) => emit('info', event, meta),
  warn: (event: string, meta?: Record<string, unknown>) => emit('warn', event, meta),
  error: (event: string, meta?: Record<string, unknown>) => emit('error', event, meta),
};
