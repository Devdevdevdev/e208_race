/** Formats an amount of money, e.g. "$12,500". */
export const formatMoney = (amount) => `$${amount.toLocaleString('en-US')}`;

/** 1st, 2nd, 3rd... for the positions of a race. */
export const getOrdinal = (position) => `${position}${['st', 'nd', 'rd'][position - 1] ?? 'th'}`;
