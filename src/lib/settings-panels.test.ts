import {
  addLine, canPlay, defaultForm, lastRunLine, pickDay, readBriefingStatus, readinessLine, scheduleLabel, speakerChoices, toggleBody, validate,
} from './briefings';
import { canEnable, canRunNow, errorLine, needsDesktopNote, readDreamFacts, readDreamStatus, statusLine, stepMinutes } from './dream';
import { canTest, digestLine, readDigest, readTexts, textsDetail, textsLine } from './notices';
import { defaultLine, protocolLine, readSonosStatus, readWifiStatus, sonosLine, stepLimit, wifiLooking } from './speakerSettings';

describe('briefings', () => {
  const status = readBriefingStatus({
    ceiling: 40, rooms: ['Kitchen', 'Bedroom'], ready: true, reason: null, hosted: 'openrouter',
    briefings: [{ kind: 'morning', enabled: true, slots: [{ days: [0, 1, 2, 3, 4], time: '06:45' }, { days: [5, 6], time: '08:30' }],
      speakers: null, volume: 25, state: 'idle', ready: true, reason: null, last_run: { outcome: 'played', played: 2, failed: { Bedroom: 'x' } } }],
  });
  const b = status.briefings[0];

  test('reads the status and says the schedule', () => {
    expect(status.ceiling).toBe(40);
    expect(scheduleLabel(b.slots)).toBe('Mon–Fri at 6:45 AM · Sat, Sun at 8:30 AM');
    expect(lastRunLine(b.last_run, null)).toBe('played on 2 speakers; Bedroom did not answer');
    expect(lastRunLine(null, { outcome: 'skipped_late', slot: '2026-12-01T06:45:00' })).toBe('skipped: ZenBot was not running at 6:45');
    expect(lastRunLine(null, { outcome: 'skipped', reason: 'sonos_off' })).toBe('skipped: Sonos is off');
    expect(canPlay(b)).toBe(true);
    expect(canPlay({ ...b, state: 'playing' })).toBe(false);
    expect(readinessLine('no_speakers')).toBe('No Sonos speaker was found.');
    expect(readinessLine('')).toBe('');
  });

  test('validates as the computer does', () => {
    expect(validate(defaultForm(40), 40)).toBe('');
    expect(validate({ ...defaultForm(40), slots: [] }, 40)).toBe('Add at least one day and time.');
    expect(validate({ ...defaultForm(40), slots: [{ days: [], time: '06:00' }] }, 40)).toBe('Pick at least one day for each line.');
    expect(validate({ ...defaultForm(40), slots: [{ days: [0], time: '6:00' }] }, 40)).toBe('Enter each time as HH:MM, from 00:00 to 23:59.');
    expect(validate({ ...defaultForm(40), slots: [{ days: [0], time: '06:00' }, { days: [0], time: '07:00' }] }, 40)).toBe('Each day can have only one time.');
    expect(validate({ ...defaultForm(40), volume: 41 }, 40)).toBe('Pick a volume from 1 to 40.');
    expect(validate({ ...defaultForm(40), enabled: false, volume: 80 }, 40)).toBe('');
    expect(validate(defaultForm(0), 0)).toBe('Your Sonos volume limit is 0.');
    expect(validate({ ...defaultForm(40), speakers: [] }, 40)).toBe('Pick from 1 to 32 speakers, or use every speaker.');
  });

  test('a day has one time; lines add only free days', () => {
    const slots = [{ days: [0, 1, 2, 3, 4], time: '06:45' }, { days: [5], time: '08:30' }];
    expect(pickDay(slots, 1, 0)).toEqual([{ days: [1, 2, 3, 4], time: '06:45' }, { days: [0, 5], time: '08:30' }]);
    expect(pickDay(slots, 0, 2)[0].days).toEqual([0, 1, 3, 4]);
    expect(addLine(slots)).toEqual([...slots, { days: [6], time: '08:00' }]);
    expect(addLine([{ days: [0, 1, 2, 3, 4, 5, 6], time: '06:00' }])).toBeNull();
  });

  test('the switch keeps the volume under the limit; speakers keep missing ones', () => {
    expect(toggleBody({ ...b, volume: 60 }, true, 40).volume).toBe(40);
    expect(toggleBody({ ...b, volume: 60 }, false, 40).volume).toBe(60);
    expect(speakerChoices(['Kitchen'], ['Kitchen', 'Garage'])).toEqual([{ name: 'Kitchen', missing: false }, { name: 'Garage', missing: true }]);
  });
});

describe('speakers', () => {
  test('sonos line and limit', () => {
    const s = readSonosStatus({ enabled: true, max_volume: 60, rooms: [{ name: 'Kitchen' }, { name: 'Bedroom' }], looking: false });
    expect(sonosLine(s)).toBe('Found 2 speakers: Kitchen, Bedroom');
    expect(sonosLine({ ...s, enabled: false })).toMatch(/Sonos is off/);
    expect(sonosLine({ ...s, rooms: [], error: 'network' })).toMatch(/Could not look/);
    expect(stepLimit(98, 5)).toBe(100);
    expect(stepLimit(3, -5)).toBe(0);
  });

  test('wifi speakers', () => {
    const w = readWifiStatus({
      default: { key: 'airplay:x', name: 'Den', protocol: 'airplay', found: false, protocol_on: true },
      protocols: { airplay: { on: true, looking: false, speakers: [{ key: 'airplay:x', name: 'Den', model: 'HomePod', also_sonos: false }] }, chromecast: { on: false }, dlna: { on: true, looking: true } },
    });
    expect(defaultLine(w)).toBe('Default speaker: Den (AirPlay) · Not found on the last look');
    expect(defaultLine(readWifiStatus({}))).toBe('No default speaker.');
    expect(protocolLine(w.protocols.chromecast, 'Chromecast')).toBe('Off. Turn on to look for Chromecast speakers.');
    expect(protocolLine(w.protocols.airplay, 'AirPlay')).toBe('');
    expect(wifiLooking(w)).toBe(true);
  });
});

describe('dreaming', () => {
  test('status and rules', () => {
    const s = readDreamStatus({ enabled: true, idle_minutes: 5, model: 'm', ready: true, waiting: 1, learned: 0, error: 'store', idle_reported: false });
    expect(statusLine(s)).toBe('Waiting: 1 conversation · Learned so far: 0 facts · Last dream: never');
    expect(errorLine(s)).toMatch(/could not be saved/);
    expect(canEnable({ ...s, model: '' })).toBe(false);
    expect(canRunNow(s, true)).toBe(true);
    expect(canRunNow({ ...s, dreaming: true }, true)).toBe(false);
    expect(needsDesktopNote(s)).toBe(true);
    expect(stepMinutes(120, 5)).toBe(120);
    expect(stepMinutes(1, -1)).toBe(1);
    expect(readDreamFacts([{ id: 'f', text: 'Likes tea.' }, { id: 'g' }, 'x'])).toHaveLength(1);
  });
});

describe('notices', () => {
  test('texts and digest lines', () => {
    const t = readTexts({ key_set: true, number: { id: 'n' }, texts: { phone_hint: '1234', before: true, rundown: true, lead_minutes: 60, evening: '20:00' }, last_error: 'refused' });
    expect(textsLine(t)).toBe("To the phone ending 1234: a reminder 1 hour before each event, and tomorrow's rundown at 8:00 PM.");
    expect(textsDetail(t)).toBe('Nothing sent yet. Telnyx was busy and did not take the last text.');
    expect(canTest(t)).toBe(true);
    expect(textsLine(readTexts({ key_set: false }))).toMatch(/Connected apps/);
    expect(digestLine(readDigest({ location: { name: 'Columbus, Ohio' }, unit: 'F', delivery: { status: 'sent' } }))).toBe('Weather for Columbus, Ohio, in °F. Today’s email was sent.');
  });
});
