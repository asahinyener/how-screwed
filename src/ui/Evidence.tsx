/** /evidence: what a specialist needs to check, reuse or criticise this project. A plain page anyone can link to. */
import { useEffect, useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { WORLDS, type Sc } from '../../shared/story.js';
import { SITE } from '../../shared/site.js';

interface Check { places: number; medianModelMinusObserved: number; medianAbsoluteGap: number; correlation: number }
interface Data { generated: string; weather: Record<'tas' | 'hd30' | 'hd35', Check>; sea: { points: number; shareAtLeastYearly: Record<string, number> }; weights: { name: string; landHighOrWorse: number; rankAgreement: number }[] }
const SCS = Object.keys(WORLDS) as Sc[];
const LAYERS = [['heat', 'Heat'], ['sea', 'Rising sea'], ['fire', 'Wildfire weather'], ['dry', 'Drought'], ['wet', 'Downpours'], ['flood', 'River floods'], ['water', 'Water stress']];
const SOURCES: [string, string, string][] = [
  ['Heat, rain, drought', 'NASA NEX-GDDP-CMIP6 through the World Bank Climate Knowledge Portal, about 30 models, 0.25°', 'https://climateknowledgeportal.worldbank.org/'],
  ['Observed weather', 'ERA5-based history through Open-Meteo, 2020 onward', 'https://open-meteo.com/en/docs/historical-weather-api'],
  ['Sea-level rise', 'IPCC AR6 regional projections, 1°', 'https://doi.org/10.5281/zenodo.6382554'],
  ['Sea floods', 'Kirezci et al. extreme sea levels, 9,864 coastal points', 'https://doi.org/10.26188/25874179.v1'],
  ['Hurricanes', 'CHAZ tropical-cyclone model, yearly odds for 1951–2014 and 2035–2064', 'https://doi.org/10.1002/2017MS001186'],
  ['Terrain', 'AWS Terrain Tiles (Mapzen)', 'https://registry.opendata.aws/terrain-tiles/'],
  ['Water stress, river floods', 'WRI Aqueduct 4.0, sub-basins', 'https://www.wri.org/aqueduct'],
  ['Forests, farms, towns, rivers', 'OpenStreetMap through OpenFreeMap', 'https://openfreemap.org/'],
];
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;

function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <div className="code"><pre tabIndex={0}>{text}</pre><button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 2000); } catch { /* the text can still be selected */ } }}>{ok ? 'Copied' : 'Copy'}</button></div>;
}
const Section = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => <section id={id}><h2>{title}</h2>{children}</section>;

export default function Evidence() {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [sc, setSc] = useState<Sc>('ssp245');
  useEffect(() => { document.title = 'Evidence and data: How Cooked?'; fetch('/data/evidence.json').then((r) => r.json()).then(setD).catch(() => setFailed(true)); }, []);
  // The page loads after the browser has looked for the #section, so go there once content is in.
  useEffect(() => { if (d || failed) document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, [d, failed]);
  const here = window.location.origin;
  return (
    <div className="evidence"><main>
      <a className="home" href="/">How Cooked?</a>
      <h1>Check our work</h1>
      <p className="intro">This page is for climate scientists, geo analysts, developers and designers. It shows how the numbers hold up, where they are weak, and how to take the data and use it yourself.</p>
      <nav aria-label="On this page"><a href="#checks">Does it hold up?</a><a href="#limits">Where it is weak</a><a href="#data">Data for GIS</a><a href="#build">Embed and API</a><a href="#design">Design and access</a><a href="#review">Review it</a></nav>

      <Section id="checks" title="Does it hold up?">
        {failed && <p role="alert">The check results did not load. Reload the page to try again.</p>}
        {d && <>
          <h3>Sea floods come out close to the IPCC</h3>
          <p>The IPCC finds that by 2100 a sea flood that used to come once a century will come at least yearly at more than half of tide gauges (Sixth Assessment Report, Working Group I, Chapter 9, high confidence). Our method, run at {d.sea.points.toLocaleString('en-US')} coastal points, gives:</p>
          <div className="bars" role="img" aria-label={SCS.map((s) => `${WORLDS[s].temp}: ${d.sea.shareAtLeastYearly[`${s}|2100`]} percent of points`).join(', ')}>{SCS.map((s) => <div key={s}><span>{WORLDS[s].temp}</span><i><b style={{ width: `${d.sea.shareAtLeastYearly[`${s}|2100`]}%` }} /></i><em>{d.sea.shareAtLeastYearly[`${s}|2100`]}%</em></div>)}<small style={{ left: '50%' }}>half</small></div>
          <h3>Models against the weather since 2020</h3>
          <p>Raw model medians for 2020–2025 compared with observed weather at {d.weather.tas.places} places people have looked up. This is not a random sample of the world. The app then shifts hot-day counts to match the observations, so later years start from reality.</p>
          <div className="scroll"><table><thead><tr><th>Measure</th><th>Typical bias, model minus observed</th><th>Typical gap</th><th>Correlation between places</th></tr></thead><tbody>
            {([['tas', 'Yearly average temperature', '°C'], ['hd30', 'Days above 30°C a year', ' days'], ['hd35', 'Days above 35°C a year', ' days']] as const).map(([k, l, u]) => <tr key={k}><th scope="row">{l}</th><td>{signed(d.weather[k].medianModelMinusObserved)}{u}</td><td>{d.weather[k].medianAbsoluteGap}{u}</td><td>{d.weather[k].correlation}</td></tr>)}
          </tbody></table></div>
          <h3>How much our weights matter</h3>
          <p>The overall score counts the worst hazard 55%, the second 30% and the third 15%. Dangers with one cause are paired first, so a dry spell is not counted as both drought and fire. That is a judgement. Changing it barely changes which places rank worse than others, but it does change how much land is called “High”. In a 2.7°C world in 2050:</p>
          <div className="scroll"><table><thead><tr><th>Weights</th><th>Land rated High or worse</th><th>Rank agreement with ours</th></tr></thead><tbody>{d.weights.map((w) => <tr key={w.name}><th scope="row">{w.name}</th><td>{w.landHighOrWorse}%</td><td>{w.rankAgreement}</td></tr>)}</tbody></table></div>
          <p className="dim">Checks last run {d.generated}. Run them yourself with <code>node scripts/check_science.mjs</code>.</p>
        </>}
      </Section>

      <Section id="limits" title="Where it is weak">
        <ul>
          <li><b>The 0–100 score is ours.</b> It ranks and communicates danger. It is not a probability, a damage estimate or a peer-reviewed index. The day counts, millimetres and centimetres behind it are the evidence.</li>
          <li><b>Not every danger is in the score.</b> It counts heat, drought with wildfire weather, downpours with river floods, water stress, hurricanes, and sea floods where you open a place. Tornadoes, hail, winter storms, landslides and smoke are missing.</li>
          <li><b>River floods and hurricanes mostly describe today.</b> River risk is the basin’s present rating, scaled by heavier rain. Hurricane odds change little in the CHAZ model; we add 5% per degree of warming for stronger storms, which is our judgement.</li>
          <li><b>Sea walls are ignored.</b> Protected cities look more exposed than they are today.</li>
          <li><b>Hurricane surge is probably too low.</b> The surge data misses many storms, so we set a floor of 1.5 m in cyclone regions.</li>
          <li><b>Humid heat is under-counted by the models,</b> so the main screen does not quote it.</li>
          <li><b>Tropical heat scores climb fast,</b> because a small rise is far outside the narrow range those places know.</li>
          <li><b>Middle estimates hide the spread.</b> Charts show the 10th–90th percentile of models where we have it. Some measures only come as a median.</li>
          <li><b>25 km cells smooth cities and mountains.</b> Terrain heights can be off by a metre or more.</li>
        </ul>
      </Section>

      <Section id="data" title="Data for GIS">
        <p>GeoTIFF, 0.25°, EPSG:4326, danger score 0–100, no data 255. Five bands: 1995–2014, 2030, 2050, 2070 and 2090. They open directly in QGIS, ArcGIS, R and Python, and hold exactly what the globe shows. The Overall and Hurricanes layers are not offered as files, because we could not confirm the licence of the hurricane data in them.</p>
        <div className="pick" role="group" aria-label="Future">{SCS.map((s) => <button className="btn" key={s} aria-pressed={sc === s} onClick={() => setSc(s)}>{WORLDS[s].temp} <span>{WORLDS[s].code}</span></button>)}</div>
        <ul className="files">{LAYERS.map(([k, l]) => <li key={k}><a href={`/data/${k}-${sc}.tif`} download><Download size={17} aria-hidden /> {l}</a></li>)}</ul>
        <p>For one place, open it on the globe and choose “Download data (CSV)”: every measure, every five years, all four futures.</p>
        <h3>Sources</h3>
        <ul>{SOURCES.map(([a, b, u]) => <li key={a}><b>{a}:</b> <a href={u} target="_blank" rel="noreferrer">{b}</a></li>)}</ul>
        <p className="dim">Each source keeps its own licence and asks for credit. Ours: {SITE.license}. <a href="/licenses">All licences and credits</a></p>
      </Section>

      <Section id="build" title="Embed and API">
        <p>Put a live place on any page. Change the coordinates, name, year and scenario (<code>ssp126</code>, <code>ssp245</code>, <code>ssp370</code>, <code>ssp585</code>).</p>
        <Copy text={`<iframe src="${here}/?lat=50.376&lon=-4.143&name=Plymouth&year=2070&scenario=ssp245&embed=1" title="Climate danger in Plymouth" width="100%" height="520" style="border:0" loading="lazy"></iframe>`} />
        <p>Or take the numbers as JSON. No key needed; limited per visitor each minute.</p>
        <Copy text={`${here}/api/place?lat=50.376&lon=-4.143&name=Plymouth`} />
        <p>Years, futures and layers are recoloured in the browser, so playing the century costs the server nothing. Place reports are cached, and share videos are encoded on the visitor’s device.</p>
      </Section>

      <Section id="design" title="Design and access">
        <ul>
          <li>Danger is always given in words and numbers as well as colour.</li>
          <li>Search, timeline, futures, layers, legend and charts work by keyboard. Choosing a point on the map itself needs a pointer; search does the same job.</li>
          <li>Motion stops when the visitor’s system asks for less of it, and a still globe replaces the map without WebGL.</li>
          <li>An automated WCAG 2.1 AA check runs on the main screens with every browser test. It cannot replace testing with disabled people, which has not happened yet.</li>
        </ul>
      </Section>

      <Section id="review" title="Review it">
        <p>Criticism is more useful to us than praise. The questions we would most like answered:</p>
        <ul>
          <li><b>Climate:</b> Is judging heat against the local past a fair way to show danger? Is our flood-return estimate sound at your coast?</li>
          <li><b>Geo:</b> Does the shoreline method hold up against your local elevation data?</li>
          <li><b>Web:</b> Where does it break or slow down on real phones and networks?</li>
          <li><b>Design:</b> After one minute, what do people believe, and is it true?</li>
        </ul>
        <p><a className="btn" href={`mailto:${SITE.email}?subject=Review%20of%20How%20Cooked`}>Send a review</a> or write to <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.</p>
        {SITE.repo && <p><a href={SITE.repo}>Read the source code</a></p>}
        {SITE.endorsements.length > 0 && <><h3>Reviewed by</h3>{SITE.endorsements.map((e) => <blockquote key={e.name}><p>{e.quote}</p><footer>{e.url ? <a href={e.url}>{e.name}</a> : e.name}, {e.role}, {e.affiliation}. Reviewed {e.reviewed}, {e.date}.</footer></blockquote>)}</>}
      </Section>
    </main></div>
  );
}
