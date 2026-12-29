import { ApiError, errorMessage } from '../lib/api';

export const importStatusKey = ['import-status'];
// Server messages end without a full stop; the client's own end with one.
export const sentence = (error: unknown) => errorMessage(error).replace(/[.!?]?$/, '.');
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** Errors that a new or replaced key fixes. */
export const needsKey = (error: unknown) => error instanceof ApiError && (error.code === 'CLAUDE_KEY_REJECTED' || error.code === 'CLAUDE_KEY_UNREADABLE' || error.code === 'CLAUDE_KEY_MISSING');
