/**
 * Password lengths, in one place for every form and server check.
 *
 * - PASSWORD_MIN: a password someone keeps (chosen by the user, or set by staff without asking
 *   them to change it).
 * - TEMP_PASSWORD_MIN: a first password the user must replace at sign-in. Lower, because a
 *   student ID can be one, and it stops working as soon as they choose their own.
 */
export const PASSWORD_MIN = 8;
export const TEMP_PASSWORD_MIN = 6;
