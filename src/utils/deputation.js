// Toronto public deputations: residents can register to speak to an item at a
// committee or community council meeting (not at City Council itself). The
// usual registration deadline is 4:30 p.m. on the business day before the
// meeting; clerks can set a different one, so the UI tells people to confirm.

const SPEAKER_BODY = /(Committee|Community Council)$|^Board of Health$/;
const NO_SPEAKERS_BODY = /^(City Council|Striking Committee|Civic Appointments Committee|Corporations Nominating Panel|Debenture Committee)$/;
const PROCEDURAL_TITLE = /^(call to order|confirmation of minutes|declarations of interest|petitions|review of the order paper|introduction of committee reports|presentations, introductions|adjournment|questions of privilege|other business)/i;

export function acceptsDeputations(committee = '') {
  return SPEAKER_BODY.test(committee) && !NO_SPEAKERS_BODY.test(committee);
}

export function itemAcceptsDeputations(item) {
  return Boolean(item) && !item.inCamera && !item.reference?.includes('.RM') && !PROCEDURAL_TITLE.test(item.title ?? '');
}

// Offset of America/Toronto from UTC, in minutes, at the given instant.
function torontoOffsetMinutes(instant) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', timeZoneName: 'shortOffset' })
    .formatToParts(instant).find(part => part.type === 'timeZoneName')?.value ?? 'GMT-5';
  const match = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return -300;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === '-' ? -minutes : minutes;
}

// 4:30 p.m. Toronto time on the last weekday before the meeting date.
export function deputationDeadline(meetingDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meetingDate ?? '')) return null;
  const day = new Date(`${meetingDate}T12:00:00Z`);
  do { day.setUTCDate(day.getUTCDate() - 1); } while ([0, 6].includes(day.getUTCDay()));
  const wallClock = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 16, 30);
  return new Date(wallClock - torontoOffsetMinutes(new Date(wallClock)) * 60_000);
}

// Returns { deadline, email } while speakers can still register, else null.
export function deputationWindow(meeting, jurisdictionId, now = new Date()) {
  if (jurisdictionId !== 'toronto' || !meeting || !acceptsDeputations(meeting.committee)) return null;
  if (!meeting.agendaItems?.some(itemAcceptsDeputations)) return null;
  const deadline = deputationDeadline(meeting.date);
  if (!deadline || now >= deadline) return null;
  return { deadline, email: meeting.email ?? null };
}

export function formatDeadline(deadline) {
  const date = deadline.toLocaleDateString('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric' });
  return `${date}, 4:30 p.m.`;
}
