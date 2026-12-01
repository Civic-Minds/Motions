import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Mic, ExternalLink, ChevronRight } from 'lucide-react';
import { deputationWindow, formatDeadline, itemAcceptsDeputations } from '../utils/deputation';
import { trackGoogleEvent } from '../utils/googleAnalytics';
import { PageMeta } from './PageMeta';

const HAVE_YOUR_SAY_URL = 'https://www.toronto.ca/city-government/council/council-committee-meetings/have-your-say/';

// Every upcoming Toronto committee meeting still taking speakers, soonest
// registration deadline first, with the items people can speak to.
export default function SpeakUpPage({ meetings = [], jurisdiction = { id: 'toronto', name: 'Toronto' } }) {
  const open = useMemo(() => meetings
    .map(meeting => ({ meeting, window: deputationWindow(meeting, jurisdiction.id) }))
    .filter(entry => entry.window)
    .map(entry => ({ ...entry, items: entry.meeting.agendaItems.filter(itemAcceptsDeputations) }))
    .sort((a, b) => a.window.deadline - b.window.deadline || a.meeting.date.localeCompare(b.meeting.date)),
  [meetings, jurisdiction.id]);

  const itemCount = open.reduce((total, entry) => total + entry.items.length, 0);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageMeta
        title={`Speak at a committee | Motions ${jurisdiction.name}`}
        description={`Every ${jurisdiction.name} committee agenda item still open for public speakers, with the sign-up deadline.`}
      />

      <div className="space-y-2">
        <div className="flex items-center gap-2 text-emerald-700">
          <Mic className="w-4 h-4" />
          <p className="text-xs font-bold uppercase tracking-wide">Speak up</p>
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Speak at a committee</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Anyone can speak to a {jurisdiction.name} committee for up to 5 minutes about an item on its agenda. Sign up with the committee clerk, usually by 4:30 p.m. the business day before the meeting.{' '}
          <a href={HAVE_YOUR_SAY_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-950">
            How it works
          </a>
        </p>
        {open.length > 0 && (
          <p className="text-xs text-slate-500">
            {itemCount} {itemCount === 1 ? 'item' : 'items'} at {open.length} {open.length === 1 ? 'meeting' : 'meetings'} open now.
          </p>
        )}
      </div>

      {open.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center space-y-2">
          <p className="text-sm text-slate-600">No committee meetings are open for speakers right now.</p>
          <p className="text-xs text-slate-500">
            Agendas are usually posted about a week before each meeting.{' '}
            <Link to="/meetings" className="font-semibold text-[#004a99] hover:underline">See upcoming meetings</Link>
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {open.map(({ meeting, window, items }) => (
            <section key={meeting.meetingReference ?? `${meeting.committee}-${meeting.date}`} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 bg-emerald-50 border-b border-emerald-100">
                <div className="min-w-0">
                  <Link
                    to={meeting.meetingReference ? `/meetings/${meeting.meetingReference}` : '/meetings'}
                    className="text-sm font-semibold text-slate-900 hover:text-emerald-800"
                  >
                    {meeting.committee}
                  </Link>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Meets {meeting.displayDate ?? meeting.date}{meeting.startTime ? `, ${meeting.startTime}` : ''}
                  </p>
                </div>
                <div className="sm:text-right shrink-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Sign up by</p>
                  <p className="text-sm font-semibold text-emerald-900">{formatDeadline(window.deadline)}</p>
                  {window.email && (
                    <a
                      href={`mailto:${window.email}?subject=${encodeURIComponent(`Request to speak: ${meeting.meetingReference ?? meeting.committee}`)}`}
                      onClick={() => trackGoogleEvent('request_to_speak_click', { meeting_id: meeting.meetingReference, city: jurisdiction.id, source: 'speak_up' })}
                      className="text-[11px] text-emerald-800 underline underline-offset-2 hover:text-emerald-950 break-all"
                    >
                      {window.email}
                    </a>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {items.map(item => (
                  <li key={item.reference}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-4 px-5 py-3 hover:bg-slate-50 transition-colors group"
                    >
                      <span className="shrink-0 w-14 pt-px text-[11px] font-mono font-bold text-slate-300">
                        {item.reference.split('.').slice(1).join('.')}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-slate-800 leading-snug group-hover:text-[#004a99]">{item.title}</span>
                        {item.wards && item.wards !== 'null' && (
                          <span className="block text-[11px] text-slate-500 mt-1">
                            {item.wards === 'All' ? 'City-wide' : `Ward${item.wards.includes(',') ? 's' : ''} ${item.wards}`}
                          </span>
                        )}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-200 group-hover:text-[#004a99] shrink-0 mt-0.5" />
                    </a>
                  </li>
                ))}
              </ul>
              <Link
                to={meeting.meetingReference ? `/meetings/${meeting.meetingReference}` : '/meetings'}
                className="flex items-center justify-end gap-1 px-5 py-2.5 border-t border-slate-100 text-xs font-semibold text-[#004a99] hover:bg-slate-50"
              >
                Full agenda <ChevronRight className="w-3 h-3" />
              </Link>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
