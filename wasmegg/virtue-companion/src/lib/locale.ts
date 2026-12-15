// Intl's default locale follows the browser UI locale and ignores the ordering of
// navigator.languages (e.g. an en-US UI still formats as en-US even when nl-NL is
// the user's preferred language), so hand Intl the ordered preference list.
export const intlLocale: Intl.LocalesArgument =
  typeof navigator !== 'undefined' && navigator.languages && navigator.languages.length > 0
    ? navigator.languages
    : undefined;

// Round a timestamp to the nearest minute so minute-precision displays don't truncate.
export function roundToMinute(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
}
