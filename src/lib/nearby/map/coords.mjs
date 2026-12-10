/**
 * WGS84 <-> GCJ-02 coordinate conversion for the AMap provider.
 *
 * Why: the site privacy model, API payloads and every other provider use WGS84,
 * while AMap basemaps and JS API calls use GCJ-02 (高德/火星坐标). Conversion
 * must happen *inside* the AMap adapter only: GCJ-02 coordinates must never be
 * written back to the page state, requests, storage or events.
 *
 * Algorithm: the standard public "eviltransform" delta formulas (Krasovsky 1940
 * ellipsoid, GCJ-02 obfuscation). GCJ-02 is not invertible in closed form, so
 * `gcj02ToWgs84` refines the approximation iteratively until the forward
 * conversion reproduces the input (sub-millimetre in practice).
 *
 * Official background (fetched 2026-11-15):
 *   - AMap FAQ: 国家测绘局规定，中国互联网地图必须使用至少加密一次的 GCJ-02 坐标。
 *     https://lbs.amap.com/faq/search?s=坐标转换
 *   - AMap FAQ: 高德地图返回高德坐标系（GCJ-02 坐标系）。
 *   - AMap web service 坐标转换文档的 `coordsys` 可选 gps/mapbar/baidu/autonavi。
 */

const PI = Math.PI;
/** Krasovsky 1940 semi-major axis used by the GCJ-02 formulas. */
const A = 6378245.0;
/** Krasovsky 1940 eccentricity squared. */
const EE = 0.00669342162296594323;

/** @typedef {{lat:number, lng:number}} LatLng */

/**
 * GCJ-02 obfuscation only applies inside China; outside this bounding box both
 * conversions are the identity.
 * @param {number} lat
 * @param {number} lng
 */
export function isInsideChina(lat, lng) {
  return lng >= 72.004 && lng <= 137.8347 && lat >= 0.8293 && lat <= 55.8271;
}

function assertCoordinate(value, label) {
  const lat = Number(value && value.lat);
  const lng = Number(value && value.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new TypeError(`${label} must be a finite {lat,lng} pair`);
  }
  return { lat, lng };
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function delta(lat, lng) {
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: dLat, lng: dLng };
}

/**
 * WGS84 -> GCJ-02. Outside China the input is returned unchanged.
 * @param {LatLng} point
 * @returns {LatLng}
 */
export function wgs84ToGcj02(point) {
  const { lat, lng } = assertCoordinate(point, 'wgs84ToGcj02 point');
  if (!isInsideChina(lat, lng)) return { lat, lng };
  const offset = delta(lat, lng);
  return { lat: lat + offset.lat, lng: lng + offset.lng };
}

/**
 * GCJ-02 -> WGS84. Iteratively inverts `wgs84ToGcj02`; identity outside China.
 * @param {LatLng} point
 * @returns {LatLng}
 */
export function gcj02ToWgs84(point) {
  const { lat, lng } = assertCoordinate(point, 'gcj02ToWgs84 point');
  if (!isInsideChina(lat, lng)) return { lat, lng };
  let guess = { lat, lng };
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const forward = wgs84ToGcj02(guess);
    guess = {
      lat: guess.lat - (forward.lat - lat),
      lng: guess.lng - (forward.lng - lng),
    };
  }
  return guess;
}

/** Convenience aliases used by the AMap adapter. */
export const toGcj02 = wgs84ToGcj02;
export const toWgs84 = gcj02ToWgs84;
