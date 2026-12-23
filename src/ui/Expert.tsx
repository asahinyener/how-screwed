/** The full evidence dossier and method notes. Loaded only when opened, with their own stylesheet. */
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import '../styles.css';
import { DossierModal } from '../components/DossierModal';
import { MethodModal } from '../components/MethodModal';
import { defaultSymptomFilter } from '../lib/symptoms';
import type { DossierSection, Report, SymptomsData } from '../types';
import type { PlaceData, Sc } from '../../shared/story.js';

interface Props { mode: 'dossier' | 'method'; place: PlaceData['place'] | null; sc: Sc; year: number; copied: boolean; onYear: (y: number) => void; onSc: (s: Sc) => void; onShare: () => void; onClip: () => void; onClose: () => void; onPlayWorld: () => void }
export default function Expert({ mode, place, sc, year, copied, onYear, onSc, onShare, onClip, onClose, onPlayWorld }: Props) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [method, setMethod] = useState(mode === 'method');
  const [section] = useState<DossierSection>('overview');
  const [symptoms, setSymptoms] = useState<SymptomsData | null>(null);
  const [filter, setFilter] = useState<Record<string, boolean>>(() => defaultSymptomFilter());
  useEffect(() => {
    if (mode !== 'dossier' || !place) return;
    const c = new AbortController();
    const q = new URLSearchParams({ lat: String(place.lat), lon: String(place.lon), name: place.name, year: String(year), scenario: sc });
    fetch(`/api/report?${q}`, { signal: c.signal }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.message); setReport(j.report); setError(''); }).catch((e) => { if (e.name !== 'AbortError') setError('The full evidence did not load. Close this and try again.'); });
    return () => c.abort();
  }, [mode, place?.lat, place?.lon, sc, year]);
  useEffect(() => {
    if (mode !== 'dossier') return;
    let live = true;
    fetch(`/api/symptoms?scenario=${sc}`).then((r) => r.json()).then((j) => live && setSymptoms(j)).catch(() => {});
    return () => { live = false; };
  }, [mode, sc]);
  return (
    <div className="expert">
      {mode === 'dossier' && !report && <div className="shade" onClick={onClose}><div className="expert-wait" role="status">{error || <><Loader2 className="spin" size={22} /> Gathering the full evidence</>}</div></div>}
      <DossierModal open={mode === 'dossier' && Boolean(report)} report={report} initialSection={section} shared={copied} symptomsData={symptoms} symptomsLoading={!symptoms} symptomFilter={filter}
        onToggleSymptom={(k) => setFilter((p) => ({ ...p, [k]: p[k] === false }))} onOpenSymptomsMap={onPlayWorld} onClose={onClose} onShare={onShare} onOpenMethod={() => setMethod(true)}
        onYearChange={(y) => onYear(Math.max(2025, y))} onScenarioChange={onSc} onOpenClip={onClip} />
      <MethodModal open={method} onClose={() => (mode === 'method' ? onClose() : setMethod(false))} />
    </div>
  );
}
