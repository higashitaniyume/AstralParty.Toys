/**
 * Joins CSS class names (including CSS Modules tokens and conditional classes),
 * omitting falsy entries.
 */
export function cx(...parts: ReadonlyArray<string | false | null | undefined>): string {
  let out = '';
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part) {
      out = out ? `${out} ${part}` : part;
    }
  }
  return out;
}
