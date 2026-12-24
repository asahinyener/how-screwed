/** Cloud-free satellite photos: EOX's Sentinel-2 mosaic of 2016 (CC BY 4.0; later years are non-commercial, and 2017 has no detail outside Europe). About 10 m per pixel, so sharp to zoom 14. */
import type { RasterSourceSpecification } from 'maplibre-gl';

export const SAT_CREDIT = 'EOxCloudless by EOX (Copernicus Sentinel data 2016)';
export const SAT_MAX = 14;
export const satTile = (z: number, x: number, y: number) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
export const SAT_SOURCE: RasterSourceSpecification = {
  type: 'raster', tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'], tileSize: 256, maxzoom: SAT_MAX,
  attribution: '<a href="https://cloudless.eox.at" target="_blank" rel="noreferrer">EOxCloudless</a> by EOX (Copernicus Sentinel data 2016), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>',
};
/** The mosaic is dark; this lifts it to look like daylight. */
export const SAT_PAINT = { 'raster-brightness-min': 0.06, 'raster-contrast': 0.12, 'raster-saturation': 0.18 };
