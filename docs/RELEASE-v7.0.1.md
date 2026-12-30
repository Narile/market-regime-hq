# Market Regime HQ · UI v7.0.1

Prepared for private preview on December 30, 2026 at 2:58 PM ET. The owner has placed publication on hold.

Engine v4.6.5 · `changes_the_share: no` · Server v5.0.0

## Intraday readings

Before the market closes, Home, Factors, All readings, group views, detail panels and Threshold Radar show the date of the most recent usable close. These observations cannot decide today's tests. A prior value remains distinct from a current or missing observation in Compare closes.

The December 30 phone review found that the comparison record omitted Gold even though the separate daily study had a valid December 29 average. The interface now uses that dated value across views. An explicitly rejected, late or conflicting input cannot supply it. An older observation retains its own date. Bitcoin bar dates are identified in UTC on Radar.

Compare closes and the failed-load view now use the shared interface components. History, Stress Test and Files use the same typography and spacing. Gold labels have room to wrap. Routine notices are quieter. Earlier Today layouts remain available.

## Boundaries and recovery

There are no server field additions, renames or removals. No changes to calculations, data providers, migrations, verification, alerts, schedules, ledger or allocation policy. No production writes are required for preview. The prior source is `d1bbeeb` on main, UI v7.0.0, Sites version 85. Retain that version and its live state for recovery.

The design suite covers a trading session and a verified close. Home tests also cover failed loads and the separate Gold study. Physical phone, Safari and screen-reader review remain open. The known directory690 selector issue is tracked separately.
