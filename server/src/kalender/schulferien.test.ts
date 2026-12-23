import { expect, test } from 'vitest';
import { leseSchulferien } from './schulferien.js';

test('JSON: Zeiträume einschließlich des letzten Tages', () => {
  const tage = leseSchulferien('{"zeitraeume":[{"name":"Weihnachten","von":"2026-12-23","bis":"2026-12-25"}]}', 'json');
  expect([...tage]).toEqual(['2026-12-23', '2026-12-24', '2026-12-25']);
});

test('iCalendar: DTEND ist der Tag nach dem letzten Ferientag; einzelne Tage ohne DTEND', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'SUMMARY:Weihnachtsferien', 'DTSTART;VALUE=DATE:20261223', 'DTEND;VALUE=DATE:20261226', 'END:VEVENT',
    'BEGIN:VEVENT', 'SUMMARY:Brückentag', 'DTSTART;VALUE=DATE:20270514', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  expect([...leseSchulferien(ics, 'ics')]).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2027-05-14']);
});

test('unbrauchbare Angaben werden mit verständlicher Meldung abgelehnt', () => {
  expect(() => leseSchulferien('{"zeitraeume":[{"von":"23.12.2026","bis":"2026-12-25"}]}', 'json')).toThrow(/von/);
  expect(() => leseSchulferien('{"zeitraeume":[{"von":"2026-12-25","bis":"2026-12-23"}]}', 'json')).toThrow(/vor/);
});
