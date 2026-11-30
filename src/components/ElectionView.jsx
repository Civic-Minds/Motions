import React, { useMemo, useState, useEffect, lazy, Suspense } from 'react';
import { Calendar, MapPin, ExternalLink, Vote, Info, Clock, CheckCircle2, AlertCircle, User, Mail, Phone, ChevronRight, ChevronDown, Building2, GraduationCap } from 'lucide-react';
import { WARD_COUNCILLORS } from '../constants/data';
import { TORONTO_WARDS } from '../constants/wards';
import { nameToSlug } from '../utils/slug';
import { Link } from 'react-router-dom';
import { cn } from '../lib/utils';
import { extractWardId } from '../utils/ward';
import { useAppContext } from '../contexts/AppContext';
import { isOnOrAfter, formatElectionDateLong, formatElectionDateFull, disclaimerText } from '../utils/electionDate';
import YourWardCard from './YourWardCard';
import { CivicCard, CivicCardFooter, CivicPill, CivicSectionLabel, ElectionSummaryCard, GuideCallout } from './ui/CivicCard';
import ElectionResultCards from './election/ElectionResultCards';
import { PageMeta } from './PageMeta';
import { previewImage } from '../utils/meta';
import ShareButton from './ShareButton';

const TorontoFullMap = lazy(() => import('./TorontoFullMap'));

const candidateCountLabel = count => `${count.toLocaleString()} candidate${count === 1 ? '' : 's'}`;

const normalizeName = name => (name || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// A sitting councillor is not automatically a 2026 candidate: they may be retiring,
// switching wards, or running for mayor. Their name must be matched against the
// nomination list before the ballot shows them as one.
function resolveIncumbentStatus(candidateData, wardId, councillorName) {
  if (!candidateData || !wardId || !councillorName) return null;
  const target = normalizeName(councillorName);
  const matches = list => (list || []).some(candidate => normalizeName(candidate.name) === target);

  if (matches(candidateData.wards?.[wardId])) return { label: 'Incumbent', status: null, onBallot: true };
  if (matches(candidateData.mayor)) return { label: 'Your councillor', status: 'Running for mayor', onBallot: false };

  const otherWard = Object.entries(candidateData.wards || {})
    .find(([id, list]) => id !== wardId && matches(list))?.[0];
  if (otherWard) return { label: 'Your councillor', status: `Running in Ward ${otherWard}`, onBallot: false };

  return { label: 'Your councillor', status: 'Not seeking re-election', onBallot: false };
}

const ELECTION_DAY_TEXT = 'October 26, 2026, from 10 a.m. to 8 p.m.';
const ADVANCE_VOTING_TEXT = 'October 6–11, 2026, from 10 a.m. to 7 p.m.';
const VOTER_INFO_URL = 'https://www.toronto.ca/city-government/elections/voter-information/';

const SOCIAL_ORDER = ['facebook', 'instagram', 'x.com', 'twitter', 'tiktok', 'youtube', 'linkedin', 'threads'];

function socialPlatform(url) {
  const value = url.toLowerCase();
  return SOCIAL_ORDER.find(platform => value.includes(platform)) || 'social media';
}

function SocialIcon({ url }) {
  const platform = socialPlatform(url);
  const common = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

  if (platform === 'facebook') return <svg {...common}><path d="M14 8h3V4h-3c-3.3 0-5 1.9-5 5v3H6v4h3v4h4v-4h3l1-4h-4V9c0-.7.3-1 1-1Z" fill="currentColor" stroke="none" /></svg>;
  if (platform === 'instagram') return <svg {...common}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none" /></svg>;
  if (platform === 'linkedin') return <svg {...common}><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M8 10v6M8 7.5v.1M12 16v-3.2a2.8 2.8 0 0 1 5.6 0V16M12 10v6" /></svg>;
  if (platform === 'youtube') return <svg {...common}><path d="M21 8.2a2.6 2.6 0 0 0-1.8-1.8C17.6 6 12 6 12 6s-5.6 0-7.2.4A2.6 2.6 0 0 0 3 8.2 27 27 0 0 0 2.6 12 27 27 0 0 0 3 15.8a2.6 2.6 0 0 0 1.8 1.8C6.4 18 12 18 12 18s5.6 0 7.2-.4a2.6 2.6 0 0 0 1.8-1.8 27 27 0 0 0 .4-3.8 27 27 0 0 0-.4-3.8Z" /><path d="m10 9 5 3-5 3V9Z" fill="currentColor" stroke="none" /></svg>;
  if (platform === 'x.com' || platform === 'twitter') return <svg {...common}><path d="m5 4 14 16M19 4 5 20" strokeWidth="2.2" /></svg>;
  if (platform === 'tiktok') return <svg {...common}><path d="M14 4v10.2a3.8 3.8 0 1 1-3-3.7M14 4c.6 2 1.9 3.2 4 3.6" strokeWidth="2.2" /></svg>;
  if (platform === 'threads') return <svg {...common}><path d="M17.8 11.2c-.3-3.4-2.4-5.2-5.7-5.2-3.1 0-5.2 1.8-5.2 4.4 0 2.8 2.2 4.3 5.1 4.3 2.4 0 4.1-1 4.1-2.8 0-1.6-1.4-2.5-3.8-2.5-3.6 0-5.7 2-5.7 4.7 0 3.5 2.7 5.9 6.5 5.9 3.9 0 6.2-2.2 6.2-5.7 0-3.7-2.4-6.6-6.7-7.3" /></svg>;
  return <ExternalLink {...common} />;
}

const TRUSTEE_BOARDS = [
  { id: 'tdsb', label: 'English public', name: 'Toronto District School Board', wardsByCityWard: { 1: '1', 2: '2', 3: '2', 4: '3', 5: '6', 6: '4', 7: '1', 8: '6', 9: '8', 10: '5', 11: '7', 12: '7', 13: '7', 14: '10', 15: '8', 16: '8', 17: '9', 18: '4', 19: '10', 20: '10', 21: '11', 22: '9', 23: '11', 24: '12', 25: '12' } },
  { id: 'tdcsb', label: 'English Catholic', name: 'Toronto Catholic District School Board', wardsByCityWard: { 1: '1', 2: '2', 3: '4', 4: '4', 5: '10', 6: '5', 7: '3', 8: '5', 9: '6', 10: '9', 11: '9', 12: '9', 13: '9', 14: '11', 15: '11', 16: '11', 17: '11', 18: '5', 19: '11', 20: '12', 21: '7', 22: '7', 23: '8', 24: '12', 25: '8' } },
  { id: 'csv', label: 'French public', name: 'Conseil scolaire Viamonde', wardNames: { 2: '2 – Est', 3: '3 – Centre', 4: '4 – Ouest' }, wardsByCityWard: { 1: '4', 2: '4', 3: '4', 4: '4', 5: '4', 6: '2', 7: '4', 8: '4', 9: '4', 10: '3', 11: '3', 12: '3', 13: '3', 14: '3', 15: '2', 16: '2', 17: '2', 18: '2', 19: '3', 20: '2', 21: '2', 22: '2', 23: '2', 24: '2', 25: '2' } },
  { id: 'cscm', label: 'French Catholic', name: 'Conseil scolaire catholique MonAvenir', wardNames: { 3: '3 – Toronto Ouest', 4: '4 – Toronto Est' }, wardsByCityWard: { 1: '3', 2: '3', 3: '3', 4: '3', 5: '3', 6: '3', 7: '3', 8: '3', 9: '3', 10: '3', 11: '3', 12: '3', 13: '3', 14: '4', 15: '4', 16: '4', 17: '4', 18: '3', 19: '4', 20: '4', 21: '4', 22: '4', 23: '4', 24: '4', 25: '4' } }
];

function CandidateList({ candidates, emptyText, incumbentName, incumbentClass, hideIncumbent = false, initialVisible = Infinity }) {
  const [showAll, setShowAll] = useState(false);
  const listedCandidates = hideIncumbent && incumbentName
    ? candidates?.filter(candidate => candidate.name.toLowerCase() !== incumbentName.toLowerCase())
    : candidates;

  if (!listedCandidates?.length) {
    return <p className="text-sm text-slate-500 italic text-center py-8">{emptyText}</p>;
  }

  const orderedCandidates = [...listedCandidates].sort((a, b) => {
    const aIsIncumbent = incumbentName && a.name.toLowerCase() === incumbentName.toLowerCase();
    const bIsIncumbent = incumbentName && b.name.toLowerCase() === incumbentName.toLowerCase();
    if (aIsIncumbent !== bIsIncumbent) return aIsIncumbent ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const visibleCandidates = showAll ? orderedCandidates : orderedCandidates.slice(0, initialVisible);

  return (
    <div className="space-y-1.5">
      {visibleCandidates.map((candidate, i) => {
        const isIncumbent = incumbentName && candidate.name.toLowerCase() === incumbentName.toLowerCase();
        const orderedSocials = [...(candidate.socials || [])].sort((a, b) => {
          const rank = url => {
            const index = SOCIAL_ORDER.indexOf(socialPlatform(url));
            return index < 0 ? 999 : index;
          };
          return rank(a) - rank(b);
        });
        return (
          <div key={`${candidate.name}-${i}`} className="flex items-center justify-between gap-3 p-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-all">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-bold text-sm text-slate-900 truncate">{candidate.name}</span>
              {isIncumbent && (
                <span className={cn("shrink-0 text-[8px] px-1.5 py-0.5 rounded-full font-black uppercase tracking-widest", incumbentClass)}>
                  Incumbent
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {candidate.website && <a href={candidate.website} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${candidate.name}'s website`} className="text-slate-500 hover:text-[#004a99]"><ExternalLink className="w-3.5 h-3.5" /></a>}
              {orderedSocials.map((social, socialIndex) => <a key={`${social}-${socialIndex}`} href={social} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${candidate.name}'s ${socialPlatform(social)} profile`} title={socialPlatform(social)} className="text-slate-500 hover:text-[#004a99]"><SocialIcon url={social} /></a>)}
              {candidate.email && <a href={`mailto:${candidate.email}`} aria-label={`Email ${candidate.name}`} className="text-slate-500 hover:text-slate-900"><Mail className="w-3.5 h-3.5" /></a>}
              {candidate.phone && <a href={`tel:${candidate.phone}`} aria-label={`Call ${candidate.name}`} className="text-slate-500 hover:text-slate-900"><Phone className="w-3.5 h-3.5" /></a>}
            </div>
          </div>
        );
      })}
      {orderedCandidates.length > initialVisible && (
        <button type="button" onClick={() => setShowAll(value => !value)} className="w-full pt-1 text-xs font-semibold text-[#004a99] hover:underline">
          {showAll ? 'Show fewer candidates' : `Show ${orderedCandidates.length - initialVisible} more candidates`}
        </button>
      )}
    </div>
  );
}

function ChangeWardButton({ onChange }) {
  const { handleSetWard } = useAppContext();
  const [open, setOpen] = useState(false);

  function selectWard(id) {
    if (!id) return;
    handleSetWard(id);
    onChange?.(id);
    setOpen(false);
  }

  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen(value => !value)} className="text-xs font-semibold text-[#004a99] hover:underline">
        Change ward
      </button>
      {open && (
        <div role="listbox" aria-label="Choose your ward" className="absolute right-0 top-7 z-20 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-xs text-slate-700 shadow-xl">
          {TORONTO_WARDS.map(ward => (
            <button key={ward.id} type="button" role="option" onClick={() => selectWard(ward.id)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-blue-50 hover:text-[#004a99]">
              Ward {ward.id} · {ward.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ChangeSystemButton({ boardId, boards, onChange }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen(value => !value)} className="text-xs font-semibold text-[#004a99] hover:underline">
        Change school system
      </button>
      {open && (
        <div role="listbox" aria-label="Choose your school system" className="absolute right-0 top-7 z-20 w-72 rounded-xl border border-slate-200 bg-white p-1.5 text-xs text-slate-700 shadow-xl">
          {boards.map(board => (
            <button key={board.id} type="button" role="option" aria-selected={board.id === boardId} onClick={() => { onChange(board.id); setOpen(false); }} className={cn("block w-full rounded-lg px-3 py-2 text-left", board.id === boardId ? "bg-blue-50 font-semibold text-[#004a99]" : "hover:bg-blue-50 hover:text-[#004a99]")}>
              {board.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// @turf/union is only needed when a trustee ward spans more than one city
// ward, and is dynamically imported so it lands in its own chunk instead of
// bloating the Election page's bundle for every visitor.
async function buildTrusteeGeojson(geoData, board) {
  if (!geoData?.features?.length) return null;
  const cityFeatures = Object.fromEntries(geoData.features.map(feature => [extractWardId(feature.properties), feature]));
  let unionPolygons = null;
  const features = [];
  for (const trusteeWard of new Set(Object.values(board.wardsByCityWard))) {
    const cityFeaturesForTrusteeWard = Object.entries(board.wardsByCityWard)
      .filter(([, mappedWard]) => mappedWard === trusteeWard)
      .map(([cityWard]) => cityFeatures[cityWard])
      .filter(Boolean);
    let geometry;
    if (cityFeaturesForTrusteeWard.length === 1) {
      geometry = cityFeaturesForTrusteeWard[0].geometry;
    } else {
      unionPolygons ??= (await import('@turf/union')).union;
      geometry = unionPolygons({ type: 'FeatureCollection', features: cityFeaturesForTrusteeWard })?.geometry;
    }
    if (geometry) features.push({ type: 'Feature', properties: { WARD_NUM: trusteeWard }, geometry });
  }
  return { type: 'FeatureCollection', features };
}

function TrusteeSection({ candidateData, wardId, geoData, onCityWardChange }) {
  const [boardId, setBoardId] = useState('tdsb');
  const [selectedTrusteeWard, setSelectedTrusteeWard] = useState(null);
  const board = TRUSTEE_BOARDS.find(item => item.id === boardId) || TRUSTEE_BOARDS[0];
  const userTrusteeWard = wardId ? board.wardsByCityWard[wardId] : null;
  const trusteeWards = [...new Set(Object.values(board.wardsByCityWard))].sort((a, b) => Number(a) - Number(b));
  const trusteeWard = selectedTrusteeWard || userTrusteeWard || null;
  const candidates = trusteeWard ? candidateData?.trustees?.[board.id]?.[trusteeWard] || [] : [];
  const [trusteeGeojson, setTrusteeGeojson] = useState(null);
  useEffect(() => {
    let cancelled = false;
    buildTrusteeGeojson(geoData, board).then(result => { if (!cancelled) setTrusteeGeojson(result); });
    return () => { cancelled = true; };
  }, [geoData, board]);
  const trusteeWardCards = trusteeWards.map(wardNumber => ({ id: wardNumber, name: board.wardNames?.[wardNumber] ? `Trustee ward ${board.wardNames[wardNumber]}` : `Trustee ward ${wardNumber}` }));
  const trusteeWardCandidateCounts = Object.fromEntries(
    trusteeWardCards.map(trusteeWardCard => {
      const count = candidateData?.trustees?.[board.id]?.[trusteeWardCard.id]?.length || 0;
      return [trusteeWardCard.id, candidateData ? `${count.toLocaleString()} candidates` : 'Loading candidates…'];
    })
  );
  const [prevBoardAndWard, setPrevBoardAndWard] = useState({ boardId, wardId });
  if (prevBoardAndWard.boardId !== boardId || prevBoardAndWard.wardId !== wardId) {
    setPrevBoardAndWard({ boardId, wardId });
    setSelectedTrusteeWard(null);
  }

  return (
    <section className="order-7 space-y-3">
      {geoData && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3 px-1">
            <h3 className="text-lg font-bold text-slate-900">Trustee candidates</h3>
            <div className="flex items-center gap-2">
              <ChangeSystemButton boardId={boardId} boards={TRUSTEE_BOARDS} onChange={setBoardId} />
              <ChangeWardButton onChange={onCityWardChange} />
              <ShareButton title="Toronto Trustee Candidates 2026" />
            </div>
          </div>
          <Suspense fallback={<div className="h-[420px] rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />}>
            <TorontoFullMap
              geojson={trusteeGeojson}
              wardActivity={trusteeWardCards}
              wardSubtextById={trusteeWardCandidateCounts}
              wardLabel="Trustee ward"
              wardLabelById={Object.fromEntries(trusteeWardCards.map(ward => [ward.id, ward.name]))}
              highlightWardId={trusteeWard || ''}
              onWardSelect={setSelectedTrusteeWard}
            />
          </Suspense>
          <CivicCard className="mt-3 gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Candidates</p>
                <p className="text-base font-bold text-slate-900">{trusteeWard ? (board.wardNames?.[trusteeWard] ? `Trustee ward ${board.wardNames[trusteeWard]}` : `Trustee ward ${trusteeWard}`) : 'Choose a trustee ward first'}</p>
              </div>
            </div>
            <CandidateList
              candidates={candidates}
              emptyText={trusteeWard ? (candidateData ? 'No trustee candidates registered yet.' : 'Loading candidates…') : 'Choose a trustee ward on the map to see its candidates.'}
              incumbentClass="bg-blue-50 text-blue-700"
            />
          </CivicCard>
        </div>
      )}
    </section>
  );
}

export default function ElectionView() {
  const { wardId: savedWardId, jurisdiction } = useAppContext();
  const voterInfoOpens = jurisdiction?.election?.voterInfoOpens;
  const voterInfoAvailable = !voterInfoOpens || isOnOrAfter(voterInfoOpens);
  const electionDate = jurisdiction?.election?.date;
  const electionOver = isOnOrAfter(electionDate);
  const [candidateData, setCandidateData] = useState(null);
  const [geoData, setGeoData] = useState(null);
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [selectedWardId, setSelectedWardId] = useState(savedWardId || null);

  useEffect(() => {
    const blobBase = import.meta.env.VITE_BLOB_BASE_URL;
    const url = import.meta.env.DEV || !blobBase ? '/data/candidates.json' : `${blobBase}/candidates.json`;
    fetch(url)
      .then(res => res.json())
      .then(data => setCandidateData(data))
      .catch(err => console.error('Failed to load candidates:', err));
  }, []);

  useEffect(() => {
    const blobBase = import.meta.env.VITE_BLOB_BASE_URL;
    fetch(blobBase ? `${blobBase}/wards.geojson` : '/data/wards.geojson')
      .then(res => res.json())
      .then(data => setGeoData(data))
      .catch(err => console.error('Failed to load ward boundaries:', err));
  }, []);
  
  const savedWard = useMemo(() => 
    TORONTO_WARDS.find(w => w.id === savedWardId),
    [savedWardId]
  );

  const wardCandidates = useMemo(() => {
    if (!candidateData || !savedWardId) return [];
    return candidateData.wards[savedWardId] || [];
  }, [candidateData, savedWardId]);

  const selectedWard = useMemo(() =>
    TORONTO_WARDS.find(w => w.id === selectedWardId),
    [selectedWardId]
  );

  const selectedWardCandidates = useMemo(() => {
    if (!candidateData || !selectedWardId) return [];
    return candidateData.wards?.[selectedWardId] || [];
  }, [candidateData, selectedWardId]);

  const councillorName = savedWardId ? WARD_COUNCILLORS[savedWardId] : null;
  const selectedCouncillorName = selectedWardId ? WARD_COUNCILLORS[selectedWardId] : null;

  const selectedIncumbentStatus = useMemo(
    () => resolveIncumbentStatus(candidateData, selectedWardId, selectedCouncillorName),
    [candidateData, selectedWardId, selectedCouncillorName]
  );

  const savedIncumbentStatus = useMemo(
    () => resolveIncumbentStatus(candidateData, savedWardId, councillorName),
    [candidateData, savedWardId, councillorName]
  );

  const wardCandidateCounts = useMemo(() => {
    if (!candidateData) return null;
    return Object.fromEntries(
      TORONTO_WARDS.map(ward => {
        const count = (candidateData.wards?.[ward.id] || []).length;
        return [ward.id, candidateCountLabel(count)];
      })
    );
  }, [candidateData]);

  return (
    <div className="flex flex-col space-y-4 pb-20">
      <PageMeta
        title="Toronto Election 2026 | Motions Toronto"
        description="Review Toronto candidates, wards, voting dates, and registration information."
        image={previewImage('Toronto Election 2026', 'Toronto municipal election')}
      />
      {/* Election races */}
      <section className="order-7 space-y-4">
        
        <div className="space-y-4">
          <div className="flex flex-col gap-3">
            {/* Intelligence Column */}
            <div className="hidden">
              <h3 className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500 px-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                Track Records
              </h3>
              
              <div className="space-y-3">
                {/* Mayor Card */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 hover:bg-white transition-all group">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                        <Building2 className="w-5 h-5 text-[#004a99]" />
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Mayor</p>
                        <p className="font-bold text-sm leading-none">Citywide</p>
                      </div>
                    </div>
                    <div className="text-right">
                       <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest">Incumbent</p>
                       <p className="text-xs text-slate-500">Olivia Chow</p>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-3">
                    <Link 
                      to="/councillors/olivia-chow"
                      className="p-3 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-all flex flex-col items-center justify-center text-center gap-1 group/btn"
                    >
                      <span className="text-xs font-bold text-slate-900 group-hover/btn:text-blue-600 transition-colors">Voting Record</span>
                      <span className="text-[9px] text-slate-500">2023–2026 Term</span>
                    </Link>
                    <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-center gap-1 grayscale opacity-50 cursor-not-allowed">
                      <span className="text-xs font-bold text-slate-900">Campaign Platform</span>
                      <span className="text-[9px] text-slate-500">Coming Soon</span>
                    </div>
                  </div>
                </div>

                {/* Councillor Card */}
                {savedWard ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 hover:bg-white transition-all group">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                          <MapPin className="w-5 h-5 text-[#004a99]" />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Ward {savedWard.id}</p>
                          <p className="font-bold text-sm leading-none">{savedWard.name}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-[#004a99] uppercase tracking-widest">{savedIncumbentStatus?.label || 'Incumbent'}</p>
                        <p className="text-xs text-slate-500">{councillorName}</p>
                        {savedIncumbentStatus?.status && (
                          <p className="text-[10px] text-amber-700 font-semibold">{savedIncumbentStatus.status}</p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <Link 
                        to={`/councillors/${nameToSlug(councillorName)}`}
                        className="p-3 rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-all flex flex-col items-center justify-center text-center gap-1 group/btn"
                      >
                        <span className="text-xs font-bold text-slate-900 group-hover/btn:text-blue-600 transition-colors">Voting Record</span>
                        <span className="text-[9px] text-slate-500">350+ Votes Tracked</span>
                      </Link>
                      <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-center gap-1 grayscale opacity-50 cursor-not-allowed">
                      <span className="text-xs font-bold text-slate-900">Candidate Record</span>
                      <span className="text-[9px] text-slate-500">Official listing</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-5 text-center space-y-3">
                    <p className="text-sm text-slate-500 italic">Save your ward to view your local representative's track record</p>
                    <Link
                      to="/wards"
                      className="inline-flex items-center gap-2 px-6 py-3 bg-white text-slate-900 rounded-2xl font-black text-sm hover:bg-blue-50 transition-all"
                    >
                      <MapPin className="w-4 h-4" />
                      Find My Ward
                    </Link>
                  </div>
                )}

                {/* Non-Incumbent Notice */}
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex gap-3 items-start">
                   <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                   <p className="text-xs text-amber-800 leading-relaxed">
                     <strong>Note for new candidates:</strong> Since new candidates do not have a City Council voting record, we will link their official campaign websites and social media platforms as they become available.
                   </p>
                </div>
              </div>
            </div>

            {/* The Candidates Column */}
            <div className="space-y-3 order-first">
              <div className="flex items-center gap-2 px-1">
                <Vote className="w-4 h-4 text-[#004a99]" />
                <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500">2026 candidates</h3>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              <div className="self-start h-fit bg-white border border-slate-200 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Mayor</p>
                    <h4 className="font-bold text-sm text-slate-900">Citywide</h4>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
                  <div>
                    <p className="text-[9px] font-bold text-emerald-700 uppercase tracking-widest">Incumbent</p>
                    <p className="text-sm font-bold text-slate-900">Olivia Chow</p>
                  </div>
                  <Link to="/councillors/olivia-chow" className="text-xs font-semibold text-[#004a99] hover:underline">Voting Record</Link>
                </div>
                <CandidateList
                  candidates={candidateData?.mayor}
                  incumbentName="Olivia Chow"
                  incumbentClass="bg-purple-50 text-purple-700"
                  hideIncumbent
                  emptyText="No other mayor candidates registered yet."
                  initialVisible={10}
                />
              </div>

              <div className="self-start h-fit bg-white border border-slate-200 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">City Councillor</p>
                <h4 className="font-bold text-sm text-slate-900">{selectedWard ? `Ward ${selectedWard.id} · ${selectedWard.name}` : 'Choose a ward first'}</h4>
                  </div>
                </div>
                {selectedWard && selectedCouncillorName && selectedIncumbentStatus && (
                  <div className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5",
                    selectedIncumbentStatus.onBallot ? "bg-slate-50 border-slate-200" : "bg-amber-50 border-amber-200"
                  )}>
                    <div>
                      <p className={cn(
                        "text-[9px] font-bold uppercase tracking-widest",
                        selectedIncumbentStatus.onBallot ? "text-[#004a99]" : "text-amber-700"
                      )}>{selectedIncumbentStatus.label}</p>
                      <p className="text-sm font-bold text-slate-900">{selectedCouncillorName}</p>
                      {selectedIncumbentStatus.status && (
                        <p className="text-[11px] text-amber-800">{selectedIncumbentStatus.status}, so they are not on this ward's ballot.</p>
                      )}
                    </div>
                    <Link to={`/councillors/${nameToSlug(selectedCouncillorName)}`} className="text-xs font-semibold text-[#004a99] hover:underline shrink-0">Voting Record</Link>
                  </div>
                )}
                <CandidateList
                  candidates={selectedWardCandidates}
                  incumbentName={selectedCouncillorName}
                  incumbentClass="bg-blue-50 text-blue-700"
                  hideIncumbent
                  emptyText={selectedWardId ? `No other candidates registered for Ward ${selectedWardId} yet.` : 'Choose a ward on the map to see its candidates.'}
                />
              </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* My ward */}
      <section className="order-2 space-y-1.5">
        <div className="grid grid-cols-1 lg:grid-cols-6 gap-3 items-stretch overflow-hidden">
          <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
            <CivicSectionLabel>My ward</CivicSectionLabel>
            <div className="grid grid-cols-2 gap-3 items-stretch flex-1 min-w-0 h-[140px]">
              <YourWardCard />
              <CivicCard className="h-[140px]">
                <CivicPill className="bg-[#004a99]/10 text-[#004a99]">Candidates</CivicPill>
                <div className="grid grid-cols-2 gap-3 flex-1 items-end">
                  <div>
                    <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Your ward</p>
                    <p className="text-2xl font-black text-[#004a99]">{savedWardId ? wardCandidates.length.toLocaleString() : '—'}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">Mayor</p>
                    <p className="text-2xl font-black text-[#004a99]">{candidateData?.mayor ? candidateData.mayor.length.toLocaleString() : '—'}</p>
                  </div>
                </div>
                <CivicCardFooter align="end">
                  <Link to="#candidates" className="text-[9px] font-semibold text-[#004a99]">See more</Link>
                </CivicCardFooter>
              </CivicCard>
            </div>
          </div>

          <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
            <CivicSectionLabel>Election information</CivicSectionLabel>
            <div className="grid grid-cols-2 gap-3 items-stretch flex-1 min-w-0">
              <ElectionSummaryCard pill={electionOver ? 'Voting closed' : 'Where to vote'} pillClass={electionOver ? 'bg-slate-100 text-slate-600' : 'bg-blue-50 text-[#004a99]'} footer={
                electionOver
                  ? <Link to="/councillors" className="shrink-0 whitespace-nowrap text-[9px] font-semibold text-[#004a99]">See council</Link>
                  : <a href="https://www.toronto.ca/city-government/elections/voter-information/myvote/" target="_blank" rel="noopener noreferrer" className="text-[9px] font-semibold text-[#004a99]">Register ↗</a>
              }>
                <p className="text-xs font-semibold text-slate-800 leading-snug flex-1">
                  {electionOver
                    ? `Voting closed ${formatElectionDateFull(electionDate)}. See who’s on council now.`
                    : voterInfoAvailable ? 'Find where and when you can vote.' : `From ${formatElectionDateLong(voterInfoOpens)}, find where and when you can vote.`}
                </p>
              </ElectionSummaryCard>

              <ElectionSummaryCard pill="How to vote" footer={<Link to="/learn/how-voting-works" className="text-[9px] font-semibold text-[#004a99] whitespace-nowrap">Non-partisan guide ↗</Link>}>
                <p className="text-xs font-semibold text-slate-800 leading-snug flex-1">What to bring, how to get help, and your voting rights.</p>
              </ElectionSummaryCard>
            </div>
          </div>

          <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
            <CivicSectionLabel>{electionOver ? 'Election result' : 'Voting days'}</CivicSectionLabel>
            <div className="grid grid-cols-2 gap-3 items-stretch flex-1 min-w-0">
              {electionOver ? (
                <ElectionResultCards electionDate={electionDate} />
              ) : (
                <>
                  <ElectionSummaryCard pill="Election day" pillClass="bg-blue-50 text-[#004a99]" footer={<a href={VOTER_INFO_URL} target="_blank" rel="noopener noreferrer" className="text-[9px] font-semibold text-[#004a99] whitespace-nowrap">Check MyVote ↗</a>}>
                    <p className="text-xs font-semibold text-slate-800 leading-snug flex-1">{ELECTION_DAY_TEXT}</p>
                  </ElectionSummaryCard>

                  <ElectionSummaryCard pill="Advance voting" footer={<a href={VOTER_INFO_URL} target="_blank" rel="noopener noreferrer" className="text-[9px] font-semibold text-[#004a99] whitespace-nowrap">Check MyVote ↗</a>}>
                    <p className="text-xs font-semibold text-slate-800 leading-snug flex-1">{ADVANCE_VOTING_TEXT}</p>
                  </ElectionSummaryCard>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Resources List */}
      <section className="order-8 space-y-4">
        <CivicSectionLabel>How to vote</CivicSectionLabel>
        <GuideCallout />

        <h3 className="text-lg font-bold text-slate-900">Official election resources</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: 'Voting',
              items: [
                { label: 'Toronto Elections (Official)', url: 'https://www.toronto.ca/city-government/elections/', description: 'Official source for voting information, dates, and results.' },
                { label: 'Voter Information', url: 'https://www.toronto.ca/city-government/elections/voter-information/', description: 'How to vote, where to vote, and eligibility requirements.' },
                { label: 'Voter Registry Check', url: 'https://www.toronto.ca/city-government/elections/voter-information/voter-registration/', description: 'Ensure your name is on the list for the upcoming election.' }
              ]
            },
            {
              label: 'Candidates',
              items: [
                { label: 'Candidate Information', url: 'https://www.toronto.ca/city-government/elections/candidate-information/', description: 'Rules and resources for people running for office.' },
                { label: 'Contribution Rebates', url: 'https://www.toronto.ca/city-government/elections/candidates-third-party-advertisers/contribution-rebates/', description: 'Learn how eligible contributions to candidates can be rebated.' }
              ]
            },
            {
              label: 'Rules',
              items: [
                { label: 'Election Signs', url: 'https://www.toronto.ca/city-government/public-notices-bylaws/bylaw-enforcement/election-signs/', description: 'Check Toronto’s rules for placing election signs.' }
              ]
            }
          ].map(group => (
            <div key={group.label} className="space-y-2">
              <CivicSectionLabel className="px-0">{group.label}</CivicSectionLabel>
              <div className="space-y-2">
                {group.items.map(item => (
                  <CivicCard
                    as="a"
                    key={item.label}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="!min-h-[88px] !p-3 !flex-row items-center"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors">{item.label}</p>
                      <p className="text-xs text-slate-500 leading-snug">{item.description}</p>
                    </div>
                    <ExternalLink className="w-4 h-4 text-slate-300 group-hover:text-[#004a99] shrink-0 transition-colors" />
                  </CivicCard>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Candidates by ward */}
      <section className="order-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-2">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">Mayor and councillor candidates</h3>
          </div>
          <div className="flex items-center gap-3">
              <ChangeWardButton onChange={setSelectedWardId} />
            <ShareButton title="Toronto Election 2026" />
          </div>
        </div>

        <Suspense fallback={<div className="w-full h-[560px] rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />}>
          <TorontoFullMap
            geojson={geoData}
            wardActivity={null}
            wardSubtextById={wardCandidateCounts}
            onWardSelect={setSelectedWardId}
            isFullscreen={mapFullscreen}
            onToggleFullscreen={() => setMapFullscreen(open => !open)}
          />
        </Suspense>
      </section>

      <TrusteeSection candidateData={candidateData} wardId={selectedWardId || savedWardId} geoData={geoData} onCityWardChange={setSelectedWardId} />

      {/* Footnote */}
      <div className="order-9 pt-8 text-center">
        <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
          {disclaimerText(jurisdiction, 'Toronto Elections')} Always verify official dates and requirements at toronto.ca.
        </p>
      </div>
    </div>
  );
}
