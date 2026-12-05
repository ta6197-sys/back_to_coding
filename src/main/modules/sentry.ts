import * as Sentry from '@sentry/node';

export class SentryService {
  static init() {
    if (!process.env.CODING_LAB_SENTRY_DSN) return;
    Sentry.init({
      dsn: process.env.CODING_LAB_SENTRY_DSN,
    });
  }
}
