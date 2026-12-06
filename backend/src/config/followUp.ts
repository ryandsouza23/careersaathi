import { env } from './environment';

/** Settings for follow-ups the agent books during a call. */
export const followUpConfig = {
  enabled: env.FOLLOWUP_ENABLED,
  timeZone: env.FOLLOWUP_TIMEZONE,
  startHour: env.FOLLOWUP_START_HOUR,
  endHour: env.FOLLOWUP_END_HOUR,
  days: env.FOLLOWUP_DAYS.split(',')
    .map((d) => Number(d.trim()))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  minMinutesAhead: env.FOLLOWUP_MIN_MINUTES_AHEAD,
  maxDaysAhead: env.FOLLOWUP_MAX_DAYS_AHEAD,
  /** Ring the student at the booked time (Hey Koala POST /call). See services/followUpScheduler. */
  autoCall: env.FOLLOWUP_AUTO_CALL,
  autoCallRetries: env.FOLLOWUP_AUTO_CALL_RETRIES,
  autoCallRetryMinutes: env.FOLLOWUP_AUTO_CALL_RETRY_MINUTES,
};
