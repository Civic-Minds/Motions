import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Lock, FileText, ChevronRight, ChevronDown, SlidersHorizontal, Mic } from 'lucide-react';
import { deputationWindow } from '../utils/deputation';
import { cn } from '../lib/utils';
import { committeeToSlug } from '../utils/slug';
import { PageMeta } from './PageMeta';

const TODAY = new Date().toISOString().slice(0, 10);

function getTypeBadge(meeting) {
  if (meeting.isCouncil) return { label: 'Council', style: 'bg-blue-100 text-blue-700' };
  const name = meeting.committee.toLowerCase();

  // Community Councils
  if (name.includes('community council')) return { label: 'Community Council', style: 'bg-indigo-100 text-indigo-700' };

  // Transit
  if (name.includes('transit commission') || name.includes('parking authority') || name.includes('infrastructure'))
    return { label: 'Transit', style: 'bg-cyan-100 text-cyan-700' };

  // Nominating panels / tribunals / sign variance / bid award — check before Finance to avoid audit keyword collision
  if (name.includes('nominating') || name.includes('tribunal') || name.includes('sign variance') ||
      name.includes('bid award') || name.includes('striking') || name.includes('appointments') ||
      name.includes('corporations nominating'))
    return { label: 'Appointments', style: 'bg-slate-100 text-slate-600' };

  // Boards & Corporations — check before Finance so TO Live subcommittees stay under Boards
  if (name.includes('createto') || name.includes('exhibition place') || name.startsWith('to live') ||
      name.includes('toronto zoo') || name.includes('atmospheric fund') || name.includes('fifa') ||
      name.includes('film') || name.includes('music') || name.includes('toronto parking'))
    return { label: 'Boards', style: 'bg-orange-100 text-orange-700' };

  // Finance
  if (name.includes('budget') || name.includes('audit') || name.includes('finance') || name.includes('investment') || name.includes('debenture'))
    return { label: 'Finance', style: 'bg-amber-100 text-amber-700' };

  // Planning & Housing
  if (name.includes('planning') || name.includes('housing') || name.includes('property standards') || name.includes('preservation'))
    return { label: 'Planning', style: 'bg-violet-100 text-violet-700' };

  // Health & Social
  if (name.includes('health') || name.includes('long-term care') || name.includes('accessibility'))
    return { label: 'Health', style: 'bg-rose-100 text-rose-700' };

  // Advisory committees
  if (name.includes('advisory') || name.includes('francophone') || name.includes('anti-black racism') ||
      name.includes('two-spirit') || name.includes('city-school'))
    return { label: 'Advisory', style: 'bg-teal-100 text-teal-700' };

  // Everything else (Executive, General Government, Economic, Service Excellence, etc.)
  return { label: 'Governance', style: 'bg-slate-100 text-slate-600' };
}

export default function MeetingsListView({ meetings = [], jurisdiction = { name: 'Toronto' } }) {
  const [searchParams] = useSearchParams();
  const urlCommittee = searchParams.get('committee');

  const [pickedTime, setTimeFilter]           = useState(null);
  const [typeFilter, setTypeFilter]           = useState('all');
  const [committeeSelect, setCommitteeSelect] = useState(urlCommittee ?? 'all');
  const [agendaFilter, setAgendaFilter]       = useState(false);
  const [inCameraFilter, setInCameraFilter]   = useState(false);
  const [panelOpen, setPanelOpen]             = useState(false);
  const panelRef = useRef(null);

  useEffect(() => {
    function handleClick(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) setPanelOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const sorted = useMemo(() => {
    return [...meetings].sort((a, b) => new Date(a.date) - new Date(b.date));
  }, [meetings]);

  const upcoming = useMemo(() => sorted.filter(m => m.date >= TODAY), [sorted]);
  const past     = useMemo(() => sorted.filter(m => m.date <  TODAY).reverse(), [sorted]);
  // Open on Upcoming unless a city has none scheduled; then show Past.
  const timeFilter = pickedTime ?? (upcoming.length === 0 && past.length > 0 ? 'past' : 'upcoming');
  const byTime   = timeFilter === 'upcoming' ? upcoming : past;
  const openForSpeakers = useMemo(() => upcoming.filter(m => deputationWindow(m, jurisdiction.id)).length, [upcoming, jurisdiction.id]);

  // Unique committee names for dropdown
  const committeeNames = useMemo(() => {
    return [...new Set(sorted.map(m => m.committee))].sort();
  }, [sorted]);

  // Type counts from time-filtered set
  const typeOptions = useMemo(() => {
    const counts = { all: byTime.length };
    byTime.forEach(m => {
      const t = getTypeBadge(m).label;
      counts[t] = (counts[t] || 0) + 1;
    });
    return counts;
  }, [byTime]);

  const displayed = useMemo(() => {
    let list = byTime;
    if (typeFilter !== 'all')     list = list.filter(m => getTypeBadge(m).label === typeFilter);
    if (committeeSelect !== 'all') list = list.filter(m => committeeToSlug(m.committee) === committeeSelect);
    if (agendaFilter)              list = list.filter(m => m.agendaItems?.length > 0);
    if (inCameraFilter)            list = list.filter(m => m.agendaItems?.some(a => a.inCamera));
    return list;
  }, [byTime, typeFilter, committeeSelect, agendaFilter, inCameraFilter]);

  const activeFilterCount = (typeFilter !== 'all' ? 1 : 0)
    + (committeeSelect !== 'all' ? 1 : 0)
    + (agendaFilter ? 1 : 0)
    + (inCameraFilter ? 1 : 0);

  // Group by month
  const grouped = useMemo(() => {
    const groups = [];
    let current = null;
    displayed.forEach(m => {
      const month = m.date.slice(0, 7);
      if (month !== current) {
        current = month;
        groups.push({ month, label: new Date(m.date + 'T12:00:00').toLocaleString('en-CA', { month: 'long', year: 'numeric' }), items: [] });
      }
      groups[groups.length - 1].items.push(m);
    });
    return groups;
  }, [displayed]);

  function clearAll() {
    setTypeFilter('all');
    setCommitteeSelect('all');
    setAgendaFilter(false);
    setInCameraFilter(false);
  }

  return (
    <div className="max-w-5xl mx-auto py-2 px-4 sm:px-6">
      <PageMeta title={`${jurisdiction.name} Meetings | Motions`} description={`Browse ${jurisdiction.name} council and committee meetings.`} />

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Meetings</h1>
          <p className="text-xs text-slate-500 mt-0.5">{jurisdiction.name} City Council &amp; committees</p>
        </div>
        {openForSpeakers > 0 ? (
          <Link to="/speak" className="flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:border-emerald-400">
            <Mic className="w-3 h-3" />
            {openForSpeakers} open for speakers
          </Link>
        ) : (
          <Calendar className="w-5 h-5 text-slate-300" />
        )}
      </div>

      {/* Single filter row */}
      <div className="flex items-center gap-1.5 mb-2 flex-nowrap overflow-x-auto pb-0.5">
        {/* Time */}
        {[
          { id: 'upcoming', label: 'Upcoming', count: upcoming.length },
          { id: 'past',     label: 'Past',     count: past.length },
        ].map(f => (
          <button
            key={f.id}
            onClick={() => { setTimeFilter(f.id); setTypeFilter('all'); }}
            className={cn(
              "shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors",
              timeFilter === f.id ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
            )}
          >
            {f.label}{f.count > 0 ? ` · ${f.count.toLocaleString()}` : ''}
          </button>
        ))}

        {Object.keys(typeOptions).length > 2 && <span className="shrink-0 w-px h-4 bg-slate-200 mx-0.5" />}

        {/* Type chips */}
        {Object.keys(typeOptions).length > 2 && ['all', ...Object.keys(typeOptions).filter(k => k !== 'all')].map(type =>
          typeOptions[type] ? (
            <button
              key={type}
              onClick={() => setTypeFilter(type)}
              className={cn(
                "shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors",
                typeFilter === type ? "bg-[#004a99] text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
              )}
            >
              {type === 'all' ? 'All types' : type}{type !== 'all' && typeOptions[type] ? ` · ${typeOptions[type]}` : ''}
            </button>
          ) : null
        )}

        <span className="shrink-0 w-px h-4 bg-slate-200 mx-0.5" />

        {/* More filters button */}
        <div className="relative shrink-0" ref={panelRef}>
          <button
            onClick={() => setPanelOpen(v => !v)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors",
              (activeFilterCount > 0 || panelOpen)
                ? "bg-[#004a99] text-white"
                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
            )}
          >
            <SlidersHorizontal className="w-3 h-3" />
            Filters{activeFilterCount > 0 ? ` · ${activeFilterCount.toLocaleString()}` : ''}
          </button>

          {/* Dropdown panel */}
          {panelOpen && (
            <div className="absolute left-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-lg z-50 p-4 space-y-4">
              {/* Committee */}
              <div>
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">Committee</p>
                <div className="relative">
                  <select
                    value={committeeSelect}
                    onChange={e => setCommitteeSelect(e.target.value)}
                    className="w-full appearance-none bg-slate-50 border border-slate-200 rounded-lg px-3 pr-8 py-2 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <option value="all">All committees</option>
                    {committeeNames.map(name => (
                      <option key={name} value={committeeToSlug(name)}>{name}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500 pointer-events-none" />
                </div>
              </div>

              {/* Toggles */}
              <div>
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">Show only</p>
                <div className="space-y-1">
                  <button
                    onClick={() => setAgendaFilter(v => !v)}
                    className={cn(
                      "w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left",
                      agendaFilter ? "bg-emerald-50 text-emerald-700" : "hover:bg-slate-50 text-slate-600"
                    )}
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    Agenda published
                    {agendaFilter && <span className="ml-auto text-emerald-500 text-[10px] font-bold">ON</span>}
                  </button>
                  <button
                    onClick={() => setInCameraFilter(v => !v)}
                    className={cn(
                      "w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left",
                      inCameraFilter ? "bg-amber-50 text-amber-700" : "hover:bg-slate-50 text-slate-600"
                    )}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    Has in-camera items
                    {inCameraFilter && <span className="ml-auto text-amber-500 text-[10px] font-bold">ON</span>}
                  </button>
                </div>
              </div>

              {activeFilterCount > 0 && (
                <button onClick={clearAll} className="w-full text-[11px] text-slate-500 hover:text-slate-600 transition-colors text-center pt-1 border-t border-slate-100">
                  Clear all filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Results count — the time tab already shows the unfiltered total */}
      {activeFilterCount > 0 && (
        <p className="text-[11px] text-slate-500 mb-4">
          {displayed.length.toLocaleString()} meeting{displayed.length !== 1 ? 's' : ''} matching filters
        </p>
      )}

      {/* Grouped list */}
      {grouped.length === 0 ? (
        <div className="py-20 text-center text-slate-500 text-sm">No meetings match these filters.</div>
      ) : (
        <div className="space-y-8">
          {grouped.map(group => (
            <div key={group.month}>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 px-1">
                {group.label}
              </p>
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                {group.items.map((meeting, i) => {
                  const badge = getTypeBadge(meeting);
                  const hasAgenda = meeting.agendaItems?.length > 0;
                  const inCameraCount = meeting.agendaItems?.filter(a => a.inCamera).length ?? 0;
                  const dest = meeting.meetingReference
                    ? `/meetings/${meeting.meetingReference}`
                    : `/committees/${committeeToSlug(meeting.committee)}`;

                  return (
                    <Link
                      key={i}
                      to={dest}
                      className="w-full flex items-center gap-4 px-5 py-3 hover:bg-slate-50 transition-colors group text-left"
                    >
                      <div className="shrink-0 w-10 text-center">
                        <p className="text-[11px] font-bold text-slate-500 uppercase leading-none">
                          {new Date(meeting.date + 'T12:00:00').toLocaleString('en-CA', { month: 'short' })}
                        </p>
                        <p className="text-xl font-black text-slate-700 leading-tight">
                          {new Date(meeting.date + 'T12:00:00').getDate()}
                        </p>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className={cn("text-[9px] font-bold px-1.5 py-0.5 rounded-full", badge.style)}>
                            {badge.label}
                          </span>
                          {!hasAgenda && (
                            <span className="text-[9px] text-slate-300 italic">Agenda pending</span>
                          )}
                          {deputationWindow(meeting, jurisdiction.id) && (
                            <span className="flex items-center gap-1 text-[9px] font-bold text-emerald-700">
                              <Mic className="w-2.5 h-2.5" />
                              Open for speakers
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold leading-snug text-slate-800 group-hover:text-[#004a99] transition-colors line-clamp-2">
                          {meeting.committee}
                        </p>
                        <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-slate-500">{meeting.startTime}</span>
                          {meeting.location && (
                            <span className="text-[11px] text-slate-500 truncate">{meeting.location}</span>
                          )}
                          {inCameraCount > 0 && (
                            <span className="flex items-center gap-1 text-[11px] text-amber-500">
                              <Lock className="w-2.5 h-2.5" />
                              {inCameraCount.toLocaleString()} in camera
                            </span>
                          )}
                          {hasAgenda && (
                            <span className="flex items-center gap-1 text-[11px] text-slate-500">
                              <FileText className="w-2.5 h-2.5" />
                              {meeting.agendaItems.length.toLocaleString()} items
                            </span>
                          )}
                        </div>
                      </div>

                      <ChevronRight className="w-4 h-4 text-slate-200 group-hover:text-[#004a99] shrink-0 transition-colors" />
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
