// Intl's default locale follows the browser UI locale and ignores the ordering of
// navigator.languages (e.g. an en-US UI still formats as en-US even when nl-NL is
// the user's preferred language), so hand Intl the ordered preference list.
export const intlLocale: Intl.LocalesArgument =
  typeof navigator !== 'undefined' && navigator.languages && navigator.languages.length > 0
    ? navigator.languages
    : undefined;
