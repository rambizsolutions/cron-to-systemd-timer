# Cron → systemd Timer Converter

Paste a crontab (multiple lines, comments, env vars, macros) and get back equivalent
systemd `.timer` and `.service` unit files, with each schedule translated field-by-field.
Common pitfalls are flagged (cron's day-of-week/day-of-month OR semantics that systemd
cannot express directly, `@reboot`, step values, Feb 29, month-end, DST), and a migration
checklist is produced. Unit files are copyable text — no zip, no network.

## What it does

- Parses a crontab: comments, blank lines, `NAME=value` env vars, `@`-macros, and standard
  5-field schedules.
- Translates each schedule to a systemd `OnCalendar=` expression, zero-padding fields
  (e.g. `30 2 * * *` → `*-*-* 02:30:00`).
- Emits a `.service` (oneshot) and `.timer` (with `Persistent=true`) per job.
- Flags pitfalls: DOM/DOW OR semantics, `@reboot`, step values, Feb 29, day 31, env vars.
- Produces a migration checklist including DST and timezone review.
- Copy buttons per unit file.

## How to run

Open `index.html` directly in a browser (works offline from the file system). No build step,
no server, no CDN.

## How to test

```
node tests/logic.test.js
```

Uses only Node's `assert`. Exits non-zero on failure.

### Passing test output

```
$ node tests/logic.test.js
ok - 42 checks passed
```

## Limits

- Only 5-field cron schedules are translated. 6-field (seconds) schedules are not supported;
  systemd timers have no sub-minute granularity anyway.
- Cron's DOM/DOW OR semantics cannot be expressed in a single systemd `OnCalendar=`.
  When both are restricted, the translation uses day-of-month only and flags it; split into
  two timers if you need both.
- `@reboot` has no timer equivalent; a oneshot `.service` is generated instead.
- Timezone: systemd uses the system timezone. `CRON_TZ` / `TZ` in the crontab is not
  translated; review manually.
- DST: systemd skips nonexistent local times and may run twice on fall-back; cron behavior
  varies by implementation. Review manually.
- Environment variables are copied verbatim into `Environment=` lines; quoting and secrets
  are your responsibility.
- Command paths and arguments are passed through unchanged; no shell expansion is performed.
