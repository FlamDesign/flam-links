/*
  mp4mux.js: writes and reads MP4 files holding one HEVC video track tagged 'hvc1', the kind Safari and the iPhone play:
  every VPS, SPS and PPS in the hvcC, none in the samples. No dependencies. Plain script: window.Mp4Mux in the browser
  (hub.js loads it with a <script> tag), module.exports in Node (require, or createRequire from an ES module).

    Mp4Mux.muxHvc1({width, height, fps, vps, sps, pps, samples, sync}) -> Uint8Array, a complete MP4
      vps, sps, pps  arrays of NAL units (Uint8Array, no start codes): one VPS, one SPS, any number of PPSs, ids distinct
      samples        one Uint8Array per frame: its NAL units, each prefixed by its 4-byte big-endian length (hvc1 form)
      sync           the keyframes' frame indices: 0-based, increasing, starting at 0, each an IRAP picture
      width, height  must be what the SPS codes (after its conformance window); fps must be 24 (see muxHvc1)
    Mp4Mux.parseMp4(bytes) -> {hvcc: {vps, sps, pps, raw}, samples, sync, width, height, timescale, durations}
      the first hvc1 track; samples and NAL units are views into bytes, raw is the hvcC box's payload, durations are per
      sample in timescale ticks. Throws on what that shape cannot carry: a fragmented file, several sample descriptions,
      composition offsets (B-frames), hvcC arrays other than VPS/SPS/PPS, a truncated file. Edit lists are ignored.

  The MP4 copies what ffmpeg wrote for the tile-swap play files (s24_hvc1.py: ffmpeg -r 24 -i X.hevc -c copy -tag:v hvc1
  -use_editlist 0 -movflags +faststart): ftyp isom 512 [isom iso2 mp41], moov before mdat, and its mvhd, tkhd, mdhd, hdlr,
  vmhd, dinf, hvc1 sample entry, hvcC and stts byte for byte. It leaves out ffmpeg's btrt, udta (the encoder's name) and
  free boxes, and writes all samples as one chunk where ffmpeg cuts ~1 MB chunks (stsc, stco).
*/
(function (root) {
'use strict';
const fail = m => { throw Error('mp4mux: ' + m); };
const T = s => Array.from(s, c => c.charCodeAt(0));
const be = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 2 ** (8 * (k - 1 - i))) % 256);
const z = n => new Uint8Array(n);
const nalType = n => (n[0] >> 1) & 63;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(n => be(n, 4));

function cat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function box(type, ...parts) { const body = cat(parts); return cat([be(8 + body.length, 4), T(type), body]); }

function rbsp(nal) {                                  // without emulation-prevention bytes (00 00 03 -> 00 00)
  const out = []; let zeros = 0;
  for (const x of nal) { if (zeros >= 2 && x === 3) { zeros = 0; continue; } out.push(x); zeros = x ? 0 : zeros + 1; }
  return Uint8Array.from(out);
}
function bits(b, pos) {
  const r = {
    u(n) {
      let v = 0;
      for (; n > 0; n--, pos++) { if (pos >= 8 * b.length) fail('a parameter set ends early'); v = v * 2 + ((b[pos >> 3] >> (7 - (pos & 7))) & 1); }
      return v;
    },
    ue() { let n = 0; while (!r.u(1)) n++; return 2 ** n - 1 + r.u(n); },
    skip(n) { pos += n; },
  };
  return r;
}
function spsInfo(nal) {                               // H.265 7.3.2.2 as far as the bit depths
  const b = rbsp(nal), r = bits(b, 16);
  r.skip(4);                                          // sps_video_parameter_set_id
  const maxSub = r.u(3), nested = r.u(1);
  r.skip(96);                                         // the general profile, tier and level: bytes 3..14, the hvcC copies them
  const sub = Array.from({ length: maxSub }, () => [r.u(1), r.u(1)]);
  if (maxSub) r.skip(2 * (8 - maxSub));
  for (const [p, l] of sub) r.skip(88 * p + 8 * l);
  r.ue();                                             // sps_seq_parameter_set_id
  const chroma = r.ue();
  if (chroma === 3) r.skip(1);                        // separate_colour_plane_flag
  let width = r.ue(), height = r.ue();
  if (r.u(1)) {                                       // the conformance window, in chroma samples
    const cw = chroma === 1 || chroma === 2 ? 2 : 1, ch = chroma === 1 ? 2 : 1;
    width -= cw * (r.ue() + r.ue()); height -= ch * (r.ue() + r.ue());
  }
  return { ptl: b.subarray(3, 15), maxSub, nested, width, height, chroma, luma8: r.ue(), chroma8: r.ue() };
}

// The HEVCDecoderConfigurationRecord (ISO/IEC 14496-15 8.3.3) as ffmpeg's ff_isom_write_hvcc derives it.
function hvcC(vps, sps, pps, width, height) {
  // shortcut: one VPS and one SPS (s24_hvc1.py asserts every segment shares them); several would need ffmpeg's merge of their profiles and levels.
  if (vps?.length !== 1 || sps?.length !== 1 || !pps?.length) fail(`want 1 VPS, 1 SPS and some PPSs, got ${vps?.length}, ${sps?.length}, ${pps?.length}`);
  const arrays = [[32, vps], [33, sps], [34, pps]];
  for (const [t, list] of arrays) for (const n of list) if (nalType(n) !== t || n.length > 0xffff) fail(`a ${n.length}-byte NAL unit of type ${nalType(n)} among the parameter sets of type ${t}`);
  const ids = pps.map(n => bits(rbsp(n), 16).ue());
  if (new Set(ids).size < ids.length || Math.max(...ids) > 63) fail(`PPS ids ${ids}: they must be distinct and below 64, or two segments decode with one PPS`);
  const v = rbsp(vps[0]), s = spsInfo(sps[0]);
  if (v.subarray(6, 18).join() !== s.ptl.join()) fail('the VPS and the SPS disagree on profile, tier or level');
  if (s.width !== width || s.height !== height) fail(`${width}x${height} given, but the SPS codes ${s.width}x${s.height}`);
  const layers = Math.max(bits(v, 28).u(3), s.maxSub) + 1;
  // shortcut: min_spatial_segmentation_idc and parallelismType are written 0 (unknown), which is what ffmpeg writes when the SPS's VUI restricts nothing; parse the VUI if a stream ever does.
  return cat([[1], s.ptl, [0xf0, 0, 0xfc, 0xfc | s.chroma, 0xf8 | s.luma8, 0xf8 | s.chroma8, 0, 0, (layers << 3) | (s.nested << 2) | 3, 3],
    ...arrays.flatMap(([t, list]) => [[0x80 | t, ...be(list.length, 2)], ...list.flatMap(n => [be(n.length, 2), n])])]);
}

function checkSample(s, i) {                          // -> whether it holds an IRAP picture
  let vcl = false, irap = false;
  for (let o = 0; o < s.length;) {
    const len = o + 4 <= s.length ? s[o] * 2 ** 24 + ((s[o + 1] << 16) | (s[o + 2] << 8) | s[o + 3]) : -1;
    if (len < 2 || o + 4 + len > s.length) fail(`sample ${i}: no NAL unit length that fits at byte ${o} (Annex B start codes instead of 4-byte lengths?)`);
    const t = (s[o + 4] >> 1) & 63;
    if (t >= 32 && t <= 34) fail(`sample ${i} carries a ${['VPS', 'SPS', 'PPS'][t - 32]}: hvc1 wants every parameter set in vps, sps and pps`);
    vcl = vcl || t < 32; irap = irap || (t >= 16 && t <= 23);
    o += 4 + len;
  }
  if (!vcl) fail(`sample ${i} holds no picture (no VCL NAL unit)`);
  return irap;
}

function muxHvc1({ width, height, fps, vps, sps, pps, samples, sync }) {
  // ffmpeg's timing for these files, copied (asked 30 Nov): timescale 12288, the first frame 492 ticks and every other 512,
  // so frame k starts 1.6 ms before k/24 and the hub's seek to k/24 lands inside frame k.
  // shortcut: 24 fps only. ffmpeg's numbers follow no rule across rates (same recipe, measured: at 25 frames start on
  // k/fps, at 30, 60 and 12 after it, where a seek to k/fps shows frame k-1); pick a rule when a second rate is needed.
  if (fps !== 24) fail(`fps ${fps}: only 24 is supported`);
  const n = samples?.length;
  if (!n) fail('no samples');
  const hvcc = hvcC(vps, sps, pps, width, height), irap = samples.map(checkSample);
  if (!Array.isArray(sync) || sync[0] !== 0) fail('sync must start with frame 0');
  sync.forEach((k, j) => {
    if (!Number.isInteger(k) || k >= n || (j && k <= sync[j - 1])) fail(`sync[${j}] = ${k}: want increasing frame indices below ${n}`);
    if (!irap[k]) fail(`sync frame ${k} is not an IRAP picture (IDR, CRA or BLA)`);
  });
  const total = 492 + 512 * (n - 1), ms = Math.ceil(total * 1000 / 12288);
  const bytes = samples.reduce((a, s) => a + s.length, 0);
  if (bytes > 0xffffffff - 8) fail('over 4 GiB of samples, which needs a 64-bit mdat');
  const moov = off => box('moov',
    box('mvhd', z(12), be(1000, 4), be(ms, 4), be(0x10000, 4), be(0x100, 2), z(10), MATRIX, z(24), be(2, 4)),
    box('trak',
      box('tkhd', be(3, 4), z(8), be(1, 4), z(4), be(ms, 4), z(16), MATRIX, be(width * 65536, 4), be(height * 65536, 4)),
      box('mdia',
        box('mdhd', z(12), be(12288, 4), be(total, 4), be(0x55c4, 2), z(2)),          // 0x55c4: language 'und'
        box('hdlr', z(8), T('vide'), z(12), T('VideoHandler\0')),
        box('minf',
          box('vmhd', be(1, 4), z(8)),
          box('dinf', box('dref', z(4), be(1, 4), box('url ', be(1, 4)))),
          box('stbl',
            box('stsd', z(4), be(1, 4), box('hvc1', z(6), be(1, 2), z(16), be(width, 2), be(height, 2), be(0x480000, 4),
              be(0x480000, 4), z(4), be(1, 2), z(32), be(24, 2), be(0xffff, 2), box('hvcC', hvcc))),
            box('stts', z(4), be(n > 1 ? 2 : 1, 4), be(1, 4), be(492, 4), n > 1 ? [...be(n - 1, 4), ...be(512, 4)] : []),
            box('stss', z(4), be(sync.length, 4), sync.flatMap(k => be(k + 1, 4))),
            box('stsc', z(4), be(1, 4), be(1, 4), be(n, 4), be(1, 4)),
            box('stsz', z(8), be(n, 4), samples.flatMap(s => be(s.length, 4))),
            box('stco', z(4), be(1, 4), be(off, 4)))))));
  const ftyp = box('ftyp', T('isom'), be(512, 4), T('isomiso2mp41'));
  const head = cat([ftyp, moov(ftyp.length + moov(0).length + 8)]);  // the one chunk starts right after mdat's header
  const out = new Uint8Array(head.length + 8 + bytes);
  out.set(head);
  out.set(be(8 + bytes, 4), head.length); out.set(T('mdat'), head.length + 4);
  let o = head.length + 8;
  for (const s of samples) { out.set(s, o); o += s.length; }
  return out;
}

function parseMp4(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), u32 = o => dv.getUint32(o);
  function kids(at, end) {
    const out = [];
    for (let o = at; end - o >= 8;) {
      let size = u32(o), hdr = 8;
      const type = String.fromCharCode(...b.subarray(o + 4, o + 8));
      if (size === 1) { size = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) fail(`box '${type}' at byte ${o} claims ${size} bytes, past its parent's end at ${end}: a truncated file?`);
      out.push({ type, at: o + hdr, end: o + size });
      o += size;
    }
    return out;
  }
  const need = (x, type, skip = 0) => kids(x.at + skip, x.end).find(k => k.type === type) || fail(`no '${type}' in '${x.type}'`);
  const top = kids(0, b.length), seen = [];
  if (top.some(k => k.type === 'moof')) fail('a fragmented MP4 (moof) is not supported');
  const moov = top.find(k => k.type === 'moov') || fail('no moov box');
  for (const trak of kids(moov.at, moov.end).filter(k => k.type === 'trak')) {
    const mdia = need(trak, 'mdia'), stbl = need(need(mdia, 'minf'), 'stbl'), stsd = need(stbl, 'stsd');
    const entry = kids(stsd.at + 8, stsd.end)[0];
    seen.push(entry?.type);
    if (entry?.type !== 'hvc1') continue;
    if (u32(stsd.at + 4) !== 1) fail('several sample descriptions');
    const raw = (h => b.subarray(h.at, h.end))(need(entry, 'hvcC', 78)), ps = { 32: [], 33: [], 34: [] };
    let p = 23;                                       // the 22-byte header, then numOfArrays
    for (let a = raw[22]; a > 0; a--) {
      const t = raw[p] & 63; let m = (raw[p + 1] << 8) | raw[p + 2]; p += 3;
      if (!ps[t]) fail(`the hvcC holds NAL units of type ${t}; only VPS, SPS and PPS are supported`);
      for (; m > 0; m--) { const len = (raw[p] << 8) | raw[p + 1]; ps[t].push(raw.subarray(p + 2, p + 2 + len)); p += 2 + len; }
    }
    if (p !== raw.length) fail(`the hvcC is ${raw.length} bytes but its arrays end at ${p}`);
    const list = kids(stbl.at, stbl.end), get = t => list.find(k => k.type === t);
    const stts = need(stbl, 'stts'), durations = [];
    for (let i = 0, e = u32(stts.at + 4); i < e; i++) for (let c = u32(stts.at + 8 + 8 * i); c > 0; c--) durations.push(u32(stts.at + 12 + 8 * i));
    const ctts = get('ctts');
    for (let i = 0, e = ctts ? u32(ctts.at + 4) : 0; i < e; i++) if (u32(ctts.at + 12 + 8 * i)) fail('composition offsets (ctts, B-frames) are not supported');
    const sz = need(stbl, 'stsz'), fixed = u32(sz.at + 4), n = u32(sz.at + 8);
    const sizes = Array.from({ length: n }, (_, i) => fixed || u32(sz.at + 12 + 4 * i));
    const sc = need(stbl, 'stsc'), runs = Array.from({ length: u32(sc.at + 4) }, (_, i) => [u32(sc.at + 8 + 12 * i), u32(sc.at + 12 + 12 * i)]);
    const co = get('stco') || get('co64') || fail('no stco or co64');
    const chunks = Array.from({ length: u32(co.at + 4) }, (_, i) => co.type === 'co64' ? Number(dv.getBigUint64(co.at + 8 + 8 * i)) : u32(co.at + 8 + 4 * i));
    const samples = [];
    chunks.forEach((off, c) => {
      const run = runs.filter(r => r[0] <= c + 1).pop() || fail('stsc does not start at chunk 1');
      for (let k = run[1]; k > 0 && samples.length < n; k--) {
        const end = off + sizes[samples.length];
        if (end > b.length) fail(`sample ${samples.length} ends at byte ${end}, past the file's ${b.length}: a truncated file?`);
        samples.push(b.subarray(off, end)); off = end;
      }
    });
    if (samples.length !== n || durations.length !== n) fail(`${n} sample sizes, ${samples.length} samples in chunks, ${durations.length} durations`);
    const ss = get('stss'), mdhd = need(mdia, 'mdhd');
    return {
      hvcc: { vps: ps[32], sps: ps[33], pps: ps[34], raw }, samples,
      sync: ss ? Array.from({ length: u32(ss.at + 4) }, (_, i) => u32(ss.at + 8 + 4 * i) - 1) : samples.map((_, i) => i),
      width: dv.getUint16(entry.at + 24), height: dv.getUint16(entry.at + 26),
      timescale: u32(mdhd.at + (b[mdhd.at] === 1 ? 20 : 12)), durations,
    };
  }
  fail(`no hvc1 track (sample entries: ${seen.join(', ') || 'none'})`);
}

const api = { muxHvc1, parseMp4 };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Mp4Mux = api;
})(typeof self !== 'undefined' ? self : this);
