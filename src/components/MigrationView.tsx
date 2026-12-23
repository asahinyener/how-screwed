import { Earth, Info, Minus, TrendingDown, TrendingUp, Users } from 'lucide-react';
import type { CrossBorderData, MigrationData, ScenarioKey } from '../types';
import { levelColor } from '../lib/format';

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

function CrossBorderPanel({ cb, countryName, onOpenMethod }: { cb: CrossBorderData | null | undefined; countryName: string; onOpenMethod: () => void }) {
  if (!cb || !cb.available) {
    return (
      <div className="cb-wrap">
        <div className="mig-panel-label">CROSS-BORDER CORRIDORS · UN DESA 2024 × GROUNDSWELL</div>
        <p className="cb-empty">{cb?.reason || 'No UN DESA 2024 bilateral corridor data for this country.'}</p>
      </div>
    );
  }
  const inbound = cb.inbound?.found ? cb.inbound : null;
  const outbound = cb.outbound?.found ? cb.outbound : null;
  if (!inbound && !outbound) {
    return (
      <div className="cb-wrap">
        <div className="mig-panel-label">CROSS-BORDER CORRIDORS · UN DESA 2024 × GROUNDSWELL</div>
        <p className="cb-empty">{cb.reason || `No bilateral corridor flows recorded for ${countryName}.`}</p>
      </div>
    );
  }
  const maxOrigin = inbound ? Math.max(1, ...inbound.topOrigins.map((o) => o.potential)) : 1;
  const maxCorr = outbound ? Math.max(1, ...outbound.corridors.map((c) => c.potential)) : 1;

  return (
    <div className="cb-wrap">
      <div className="cb-head">
        <div>
          <div className="mig-panel-label">CROSS-BORDER CORRIDORS · UN DESA 2024 × GROUNDSWELL</div>
          <h4 className="cb-title">Who would cross a border — and along which existing corridor?</h4>
        </div>
        <span className="cb-ceiling-tag">Upper-bound ceiling · not a forecast</span>
      </div>
      <p className="cb-intro">
        Groundswell stops at internal movement. To make cross-border pressure visible without inventing a forecast, we take each Groundswell origin country&apos;s projected internal climate migrants and route them along <b>existing 2024 diaspora shares</b> from UN DESA&apos;s bilateral migrant-stock matrix. Country-level view — not city-specific.
      </p>

      <div className={`cb-grid ${inbound && outbound ? 'two' : 'one'}`}>
        {inbound && (
          <div className="cb-panel inbound">
            <div className="cb-panel-label">INBOUND · CORRIDOR-WEIGHTED CEILING</div>
            <div className="cb-big">
              {fmtCompact(inbound.migrants)}
              <small>people by {inbound.dataYear}{inbound.clampedToHorizon ? ' (Groundswell horizon)' : ''}</small>
            </div>
            <div className="cb-sub">
              {inbound.shareOfPopulationPct !== null && (
                <><b>≈{inbound.shareOfPopulationPct.toFixed(1)}%</b> of the 2024 population</>
              )}
              {inbound.per1000Residents !== null && <> · {inbound.per1000Residents.toFixed(0)} per 1,000 residents</>}
            </div>
            {inbound.stock2024 !== null && (
              <div className="cb-context">
                For scale: {countryName} already hosts {fmtCompact(inbound.stock2024)} international migrants{inbound.stockPctPopulation !== null ? ` (${inbound.stockPctPopulation.toFixed(1)}% of population)` : ''} (UN DESA, 2024).
              </div>
            )}
            <div className="cb-years">
              {inbound.byYear.map((y) => (
                <span key={y.year}><b>{fmtCompact(y.migrants)}</b> by {y.year}</span>
              ))}
            </div>
            {inbound.topOrigins.length > 0 && (
              <div className="cb-list">
                <div className="cb-list-title">TOP ORIGIN CORRIDORS · POTENTIAL BY {inbound.dataYear}</div>
                {inbound.topOrigins.map((o) => (
                  <div className="cb-row" key={o.code}>
                    <div className="cb-row-head">
                      <b>{o.name}</b>
                      <span>{fmtCompact(o.potential)}</span>
                    </div>
                    <div className="cb-row-track"><i style={{ width: `${Math.max(2, (o.potential / maxOrigin) * 100)}%` }} /></div>
                    <div className="cb-row-sub">{o.corridorSharePct.toFixed(1)}% of that origin&apos;s emigrants already live here · {fmtCompact(o.stock2024)} stock in 2024</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {outbound && (
          <div className="cb-panel outbound">
            <div className="cb-panel-label">OUTBOUND · EXISTING DIASPORA CORRIDORS</div>
            <div className="cb-big">
              {fmtCompact(outbound.internalTotal?.migrants)}
              <small>internal climate migrants by {outbound.dataYear} (Groundswell)</small>
            </div>
            <div className="cb-sub">
              If projected internal migrants moved abroad along existing diaspora ties, the main corridors point to:
            </div>
            {outbound.corridors.length > 0 ? (
              <div className="cb-list">
                <div className="cb-list-title">WHERE EXISTING DIASPORA CORRIDORS LEAD · CEILING BY {outbound.dataYear}</div>
                {outbound.corridors.map((c) => (
                  <div className="cb-row" key={c.code}>
                    <div className="cb-row-head">
                      <b>{c.name}</b>
                      <span>{fmtCompact(c.potential)}</span>
                    </div>
                    <div className="cb-row-track"><i style={{ width: `${Math.max(2, (c.potential / maxCorr) * 100)}%` }} /></div>
                    <div className="cb-row-sub">{c.sharePct.toFixed(1)}% of {cb.countryName || countryName}&apos;s emigrants live in {c.name} · {fmtCompact(c.stock2024)} in 2024</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="cb-empty">No major mapped diaspora corridors in the 2024 matrix.</p>
            )}
          </div>
        )}
      </div>

      {!outbound && (
        <div className="cb-context cb-no-outbound">
          Note: {countryName} is not one of Groundswell&apos;s 112 origin countries, so no outbound corridor ceiling is computed for its own residents. The inbound figure covers only modelled origins with existing diaspora ties here; it is not a full migration forecast.
        </div>
      )}

      <div className="cb-method">
        <b>How honest is this number?</b> It is a deliberately generous ceiling, not a prediction of border crossings. Most climate displacement is internal; this proxy assumes every projected internal climate migrant could move abroad and that diaspora shares stay frozen at 2024 levels. It ignores future corridor formation, policy, cost, return migration and transit. The value is in showing <i>where existing ties concentrate pressure</i> — including in rich countries that Groundswell&apos;s internal-only model leaves unrated. The map&apos;s <b>Into rich countries</b> layer and the story clip show this corridor ceiling globally; Gulf states &amp; Hong Kong show high shares because existing migrant stocks already make up a large share of their population.
        <button className="text-link inline" onClick={onOpenMethod}>Method &amp; limits</button>
      </div>
    </div>
  );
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
      <section className="block migration-section" id="sec-migration" aria-label="Climate migration">
        <div className="eyebrow">CLIMATE MIGRATION · GROUNDSWELL (WORLD BANK) + UN DESA CORRIDORS</div>
        <h3 className="section-title">Who moves in — and who leaves?</h3>
        <div className="migration-card uncovered">
          <div className="mig-uncovered-head">
            <div className="mig-uncovered-icon">
              <Users size={20} strokeWidth={2.2} />
            </div>
            <div>
              <div className="mig-panel-label">{m.iso3 ? `${m.iso3} · ` : ''}UNRATED FOR INTERNAL MIGRATION — RICH-COUNTRY BLIND SPOT</div>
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
              <span>low end of the more climate-friendly scenario — {Math.round((1 - g.lowEnd / g.upTo) * 100)}% lower than the pessimistic ceiling inside those countries</span>
            </div>
            <div>
              <b>{Math.round(g.destinationSharePct ?? 65.5)}%</b>
              <span>of the world&apos;s {g.internationalMigrants ? (g.internationalMigrants / 1e6).toFixed(0) : 304}M international migrants live in high-income countries (UN DESA, {g.unDesaYear ?? 2024})</span>
            </div>
            <div>
              <b>0</b>
              <span>Groundswell scenarios count cross-border climate movement — rich countries are insulated in the data, not in reality</span>
            </div>
          </div>

          <div className="mig-uncovered-cb">
            <div className="mig-uncovered-cb-head">
              <Earth size={16} />
              <div>
                <div className="mig-panel-label">SO WE MODELLED THE CROSS-BORDER PRESSURE WE CAN MEASURE</div>
                <p>Inbound corridor-weighted ceiling for {m.countryName} from the countries Groundswell does model — using existing UN DESA diaspora ties.</p>
              </div>
            </div>
            <CrossBorderPanel cb={m.crossBorder} countryName={m.countryName} onOpenMethod={onOpenMethod} />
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
    <section className="block migration-section" id="sec-migration" aria-label="Climate migration">
      <div className="eyebrow">CLIMATE MIGRATION · GROUNDSWELL (WORLD BANK) + UN DESA CORRIDORS</div>
      <h3 className="section-title">Will people move in here — or leave?</h3>
      <p className="section-desc">
        Groundswell projects where climate impacts make places more or less attractive than a no-climate world. Positive = a receiving area for climate-driven internal movement; negative = people leaving sooner or arriving less. A separate cross-border corridor proxy below uses UN DESA diaspora data to show where international pressure would concentrate.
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
              <span className="mig-pressure-label">Migration pressure band</span>
              <div className="mig-pressure-num band">{pressure.level}</div>
              <span className="mig-pressure-level">{local.found && local.relPct !== null ? `${fmtRel(local.relPct)} local pop. by ${yearShown}` : pressure.directionLabel}</span>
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

        <CrossBorderPanel cb={m.crossBorder} countryName={m.countryName} onOpenMethod={onOpenMethod} />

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
