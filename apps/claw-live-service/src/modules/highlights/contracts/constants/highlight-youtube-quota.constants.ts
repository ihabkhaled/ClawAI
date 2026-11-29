/**
 * YouTube's project quota resets at midnight Pacific time, so the quota day is a Pacific calendar
 * date, never a UTC or server-local one (the two would use different rows for 7 to 8 hours a day,
 * and the daylight-saving change moves that boundary).
 */
export const HIGHLIGHT_YOUTUBE_QUOTA_TIME_ZONE = 'America/Los_Angeles';
/** The form of `highlight_youtube_quota_days.day` and `highlight_youtube_user_quota_days.day`; also checked in SQL. */
export const HIGHLIGHT_QUOTA_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
