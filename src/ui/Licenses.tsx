/** /licenses: what may be reused, and the credit every source asks for. The full inventory is LICENSE-DATA.md. */
import { useEffect } from 'react';
import { SITE } from '../../shared/site.js';

const BY = 'https://creativecommons.org/licenses/by/4.0/';
const SOURCES: [what: string, credit: string, url: string, licence: string][] = [
  ['Heat, rain, drought, fire weather', 'World Bank Climate Change Knowledge Portal, CMIP6 0.25-degree, doi:10.57966/b54h-7s87, modified. From NASA NEX-GDDP-CMIP6, Thrasher et al. 2022', 'https://datacatalog.worldbank.org/search/dataset/0042297', 'CC BY 4.0'],
  ['Weather records since 1950', 'World Bank Climate Change Knowledge Portal, ERA5 0.25-degree, doi:10.57966/128g-6s70. Contains modified Copernicus Climate Change Service information 2026', 'https://datacatalog.worldbank.org/search/dataset/0065626', 'CC BY 4.0'],
  ['Forecasts and recent weather', 'Weather data by Open-Meteo.com', 'https://open-meteo.com/', 'CC BY 4.0, free service for non-commercial use'],
  ['River records', 'GloFAS v4 through Open-Meteo. Contains modified Copernicus Emergency Management Service information 2026', 'https://ewds.climate.copernicus.eu/licences/cems-floods', 'CEMS-FLOODS licence'],
  ['Water stress, river flood risk', 'Aqueduct 4.0, World Resources Institute, doi:10.46830/writn.23.00061, modified', 'https://www.wri.org/aqueduct', 'CC BY 4.0'],
  ['Sea-level rise', 'Garner et al. 2021, IPCC AR6 Sea Level Projections, doi:10.5281/zenodo.6382554, modified', 'https://doi.org/10.5281/zenodo.6382554', 'CC BY 4.0'],
  ['Sea floods', 'Kirezci et al., doi:10.26188/25874179.v1, modified', 'https://doi.org/10.26188/25874179.v1', 'CC BY 4.0'],
  ['Sinking and rising land', 'Oelsmann et al., doi:10.5281/zenodo.19830370, modified', 'https://doi.org/10.5281/zenodo.19830370', 'CC BY 4.0'],
  ['Hurricanes', 'CHAZ, Lee et al. 2018, doi:10.1002/2017MS001186, through the World Bank portal', 'https://doi.org/10.1002/2017MS001186', 'Not confirmed'],
  ['Population', 'CIESIN, GPWv4 Revision 11. Jones & O’Neill 2020, doi:10.7927/m30p-j498', 'https://doi.org/10.7927/H4JW8BX5', 'CC BY 4.0, and use with credit'],
  ['Climate migration', 'CIDR, CIESIN and World Bank 2023, Groundswell, doi:10.7927/c5kq-fb78, modified', 'https://doi.org/10.7927/c5kq-fb78', 'CC BY 4.0'],
  ['Migrant numbers', 'United Nations, DESA, Population Division (2024), International Migrant Stock 2024', 'https://github.com/datasets/international-migrant-stock', 'CC BY 3.0 IGO'],
  ['Food security', 'FAO, FAOSTAT: Suite of Food Security Indicators', 'https://www.fao.org/faostat/en/#data/FS', 'CC BY 4.0'],
  ['Country statistics', 'World Bank Open Data', 'https://data.worldbank.org/', 'CC BY 4.0'],
  ['Disaster list', 'European Union, EFFIS (modified). GDACS, European Commission and United Nations. NASA EONET. National Interagency Fire Center', 'https://forest-fire.emergency.copernicus.eu/about-effis/data-license', 'EFFIS: CC BY 4.0. Others: open, terms vary'],
  ['Fire weather pilot', 'NASA NEX-GDDP-FWI (provisional)', 'https://zenodo.org/records/10433232', 'CC0'],
  ['Satellite photos', 'EOxCloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), brightened', 'https://cloudless.eox.at', 'CC BY 4.0'],
  ['Map tiles', 'OpenFreeMap © OpenMapTiles, data from OpenStreetMap', 'https://www.openstreetmap.org/copyright', 'ODbL'],
  ['Coasts, borders, lakes, towns', 'Made with Natural Earth', 'https://www.naturalearthdata.com/', 'Public domain'],
  ['Terrain', 'AWS Terrain Tiles by Mapzen: ArcticDEM, Geoscience Australia, data.gv.at, Natural Resources Canada, EU-DEM (Copernicus), ETOPO1, INEGI, LINZ, Kartverket, Environment Agency, USGS', 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md', 'Open, credit each source'],
  ['Place search', 'GeoNames through Open-Meteo', 'https://www.geonames.org/', 'CC BY 4.0'],
  ['Country names', 'lukes/ISO-3166-Countries-with-Regional-Codes', 'https://github.com/lukes/ISO-3166-Countries-with-Regional-Codes', 'CC BY-SA 4.0'],
  ['Fonts', 'Bricolage Grotesque, IBM Plex Mono, Instrument Serif', 'https://openfontlicense.org/', 'SIL Open Font License 1.1'],
];
export default function Licenses() {
  useEffect(() => { document.title = 'Licences and sources: How Cooked?'; }, []);
  const mail = <a href={`mailto:${SITE.email}?subject=Licence%20question`}>{SITE.email}</a>;
  return (
    <div className="evidence"><main>
      <a className="home" href="/">How Cooked?</a>
      <h1>Licences and sources</h1>
      <p className="intro">What you may reuse, and who made the data behind this site.</p>
      <section><h2>What you may use</h2>
        <ul>
          <li><b>Our code:</b> MIT licence. Use it for anything and keep the notice.</li>
          <li><b>Our danger layers and texts:</b> <a href={BY}>CC BY 4.0</a>. Use, change or sell them, and give credit.</li>
          <li><b>Videos and pictures you make here:</b> share them freely and keep the credit line at the bottom.</li>
          <li><b>Not yet free to reuse:</b> the Overall and Hurricanes map layers. They contain hurricane data whose licence we have not been able to confirm, so we do not offer them as downloads.</li>
        </ul>
        <h3>Credit line to copy</h3>
        <blockquote><p>How Cooked? (CC BY 4.0), based on data from the World Bank Climate Change Knowledge Portal, NASA, WRI Aqueduct and IPCC AR6. Modified.</p></blockquote></section>
      <section><h2>Where the data comes from</h2><p>Each source keeps its own licence. None of them endorses this site.</p>
        <div className="scroll"><table><thead><tr><th>What</th><th>Credit</th><th>Licence</th></tr></thead><tbody>{SOURCES.map(([w, c, u, l]) => <tr key={w}><th scope="row">{w}</th><td><a href={u} target="_blank" rel="noreferrer">{c}</a></td><td>{l}</td></tr>)}</tbody></table></div></section>
      <section><h2>Something missing?</h2><p>If we use your work and the credit is wrong or missing, write to {mail} and we will fix it.</p></section>
    </main></div>
  );
}
