import { Info, Minus, TrendingDown, TrendingUp, Users } from 'lucide-react';
import type { MigrationData, ScenarioKey } from '../types';
import { levelColor, scoreRounded } from '../lib/format';

const DIR_COLOR: Record<string, string> = { in: '#ff6f8e', out: '#5b9cff', low: '#9aa69f' };
const SC_CODES: Record<ScenarioKey, string> = { ssp126: 'SSP1-2.6 · Low', ssp245: 'SSP2-4.5 · Mid', ssp370: 'SSP3-7.0 · High', ssp585: 'SSP5-8.5 · Very high' };
const SC_SHORT: Record<ScenarioKey, string> = { ssp126: 'Rapid cuts', ssp245: 'Middle', ssp370: 'High emissions', ssp585: 'Very high' };

function fmtPeople(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return Math.round(n).toLocaleString('en-US');
}
function fmtSignedPeople(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const v = Math.round(n);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US')}`;
}
function fmtCompact(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const v = Math.abs(n);
  if (v >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (v >= 1e4) return `${Math.round(n / 1e3).toLocaleString('en-US')}k`;
  return Math.round(n).toLocaleString('en-US');
}
function fmtRel(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n) < 1 ? Math.abs(n).toFixed(2) : Math.abs(n).toFixed(1)}%`;
}

interface Props {
  migration: MigrationData;
  scenario: ScenarioKey;
  onScenarioChange: (s: ScenarioKey) => void;
  onOpenMethod: () => void;
}

export function MigrationView({ migration, scenario, onScenarioChange, onOpenMethod }: Props) {
  const m = migration;
  if (!m.covered) {
    const g = m.global || { upTo: 216000000, lowEnd: 44000000, countriesModelled: 112 };
    return (
      <section className="block migration-section" aria-label="Climate migration">
        <div className="eyebrow">CLIMATE MIGRATION · GROUNDSWELL (WORLD BANK)</div>
        <h3 className="section-title">Who moves in — and who leaves?</h3>
        <div className="migration-card uncovered">
          <div className="mig-uncovered-head">
            <div className="mig-uncovered-icon">
              <Users size={20} strokeWidth={2.2} />
            </div>
            <div>
              <div className="mig-panel-label">{m.iso3 ? `${m.iso3} · ` : ''}UNRATED — RICH-COUNTRY BLIND SPOT</div>
              <h4>{m.countryName} is outside Groundswell&apos;s 112-country model. That is not a clean bill of health.</h4>
            </div>
          </div>
          <p className="migration-mechanism">{m.mechanism}</p>
          <div className="mig-global-stats">
            <div>
              <b>{(g.upTo / 1e6).toFixed(0)}M</b>
              <span>internal climate migrants by 2050 across the 112 modelled countries (pessimistic scenario)</span>
            </div>
            <div>
              <b>{(g.lowEnd / 1e6).toFixed(0)}M</b>
              <span>low end with rapid, inclusive development — an 80% reduction inside those countries</span>
            </div>
            <div>
              <b>{g.destinationSharePct ?? 64}%</b>
              <span>of the world&apos;s 281M international migrants live in high-income countries (UN DESA, 2020)</span>
            </div>
            <div>
              <b>0</b>
              <span>Groundswell scenarios count cross-border climate movement — rich countries are insulated in the data, not in reality</span>
            </div>
          </div>
          <div className="evidence-note">
            <Info size={13} />
            <span>{m.evidenceNote}</span>
          </div>
        </div>
      </section>
    );
  }

  const local = m.local!;
  const country = m.country!;
  const scen = m.scenarios2050 || [];
  const pressure = m.pressure;
  const dColor = DIR_COLOR[local.dir] || DIR_COLOR.low;
  const DirIcon = local.dir === 'in' ? TrendingUp : local.dir === 'out' ? TrendingDown : Minus;
  const yearShown = m.dataYear || 2050;

  return (
    <section className="block migration-section" aria-label="Climate migration">
      <div className="eyebrow">CLIMATE MIGRATION · GROUNDSWELL (WORLD BANK)</div>
      <h3 className="section-title">Will people move in here — or leave?</h3>
      <p className="section-desc">
        Groundswell projects where climate impacts make places more or less attractive than a no-climate world. Positive = a receiving area for climate-driven internal movement; negative = people leaving sooner or arriving less.
      </p>

      <div className="migration-card">
        <div className="migration-head">
          <div className="mig-headline">
            <span className="mig-dir-badge" style={{ color: dColor, borderColor: `${dColor}55`, background: `${dColor}14` }}>
              <DirIcon size={14} strokeWidth={2.4} /> {local.found ? local.label : 'National picture only'}
            </span>
            <small className="mig-horizon">
              {m.horizonNote}
            </small>
          </div>
          {pressure && (
            <div className="mig-pressure" style={{ ['--pcolor' as string]: levelColor(pressure.level) }}>
              <span className="mig-pressure-label">Migration pressure</span>
              <div className="mig-pressure-num">
                {scoreRounded(pressure.score)}
                <small>/100</small>
              </div>
              <span className="mig-pressure-level">{pressure.level}</span>
            </div>
          )}
        </div>

        <div className="mig-grid">
          <div className="mig-panel local" style={{ ['--dcolor' as string]: dColor }}>
            <div className="mig-panel-label">THIS 1/8° CELL (~14 KM) · {yearShown}</div>
            <div className="mig-big" style={{ color: dColor }}>
              {local.found ? fmtSignedPeople(local.net) : '—'}
              <small>people</small>
            </div>
            <div className="mig-sub">
              {local.found ? (
                <>
                  <b style={{ color: dColor }}>{fmtRel(local.relPct)}</b> vs. a no-climate world
                </>
              ) : (
                'No cell-level value'
              )}
            </div>
            <div className="mig-small">
              Net climate-attributable population change, ensemble mean.
              {local.found && local.movedToPopulatedCell ? ` Nearest populated cell sampled (${Math.abs(local.cellLat || 0).toFixed(2)}°${local.cellLat! >= 0 ? 'N' : 'S'}, ${Math.abs(local.cellLon || 0).toFixed(2)}°${local.cellLon! >= 0 ? 'E' : 'W'}).` : ''}
            </div>
          </div>

          <div className="mig-panel country">
            <div className="mig-panel-label">{m.iso3} · COUNTRY-WIDE · {yearShown}</div>
            <div className="mig-big">
              {fmtCompact(country.migrants)}
              <small>internal climate migrants</small>
            </div>
            <div className="mig-sub">
              <b>{country.sharePct.toFixed(1)}%</b> of projected population
            </div>
            <div className="mig-range">
              <span>4-model range</span>
              <b>
                {fmtCompact(country.min)}–{fmtCompact(country.max)}
              </b>
            </div>
            <div className="mig-small">
              Groundswell&apos;s {m.scenario?.mixLabel}. Country totals follow its model-run average; local cells use the ensemble-mean field.
            </div>
          </div>
        </div>

        <div className="mig-compare">
          <div className="mig-compare-head">
            <span className="mig-panel-label">BY 2050, THE PATHWAY CHANGES THE SCALE</span>
            <span className="mig-compare-hint">click to switch pathway</span>
          </div>
          <div className="mig-scenarios" role="group" aria-label="Migration by emissions pathway for 2050">
            {scen.map((s) => {
              const c = DIR_COLOR[s.localDir || 'low'] || DIR_COLOR.low;
              return (
                <button
                  key={s.key}
                  className={`mig-sc ${s.selected ? 'active' : ''}`}
                  style={{ ['--mcolor' as string]: c }}
                  onClick={() => onScenarioChange(s.key)}
                  title={`${SC_CODES[s.key]} — ${s.mixLabel}`}
                  aria-pressed={s.selected}
                >
                  <span className="mig-sc-code">{SC_CODES[s.key]}</span>
                  <b style={{ color: c }}>{s.localNet === null ? '—' : fmtSignedPeople(s.localNet)}</b>
                  <small>{SC_SHORT[s.key]} · local net</small>
                  <em>{fmtCompact(s.countryMigrants)} country-wide</em>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mig-mechanism">
          <div className="mechanism-kicker" style={{ color: dColor }}>
            <span style={{ background: dColor }} />
            HOW CLIMATE MOVES PEOPLE HERE
          </div>
          <p className="mechanism">{m.mechanism}</p>
        </div>

        <div className="evidence-note">
          <Info size={13} />
          <span>
            {m.evidenceNote}{' '}
            <button className="text-link inline" onClick={onOpenMethod}>
              Method &amp; limits
            </button>
          </span>
        </div>
      </div>
    </section>
  );
}
