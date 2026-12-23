/**
 * The letters of a label: 「100 - 200」 is 「100-200」, as in a table and in
 * running text. How far apart they are set is no part of what it says, but
 * between two figures, which are not one.
 */
export const lettersOf = (text: string): string => text.replace(/(?<!\p{Nd})\s+|\s+(?!\p{Nd})/gu, '');
