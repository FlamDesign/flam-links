/*
  The tile splice, in the browser (asked 30 Nov: "i wanted to use tile approch. to demonstrate our technic"). A look's
  video is put together here from two downloads instead of being downloaded whole:
    base_shared.bin   the category's base loop without the tiles any look replaces (Annex B), shared by every look;
    <look>.tiles      the look's own tile slices: 1 B version (1), 4 B picture count; per picture 1 B slice count; per
                      slice 1 B tile index, 4 B big-endian length, the NAL unit (sku_assets.py writes both).
  Per picture the look's slices go in at their tile positions among the base's (sku_routes.py / cell_streams.merge_cells
  already rewrote them into the base's picture, so this is insertion only). Then s24_hvc1.py's hvc1 step: every segment
  is its own encode with its own tile grid, so its own PPS, and all of them have id 0; here segment g's PPS becomes id g
  and every slice of segment g points at it (header bits only; the coded data is copied byte for byte), so all the
  parameter sets can travel in the MP4's header, which Safari and the iPhone require (hvc1).
    TileSplice.assembleLook(baseSharedBin, manifest, tilesBin, fps) -> { vps, sps, pps, samples, sync, width, height, fps }
  bins are Uint8Array or ArrayBuffer, manifest the asset set's manifest.json, parsed; fps the clip's (m.json's; the
  manifest has none). vps, sps: [one NAL]; pps: one NAL per segment, id = segment; samples: per picture its NAL units
  with 4-byte big-endian lengths (hvc1 form); sync: the pictures that are whole-picture keyframes. Anything this does not
  expect (a .tiles that does not fit the base or the manifest, a slice header outside Kvazaar's layout, which
  schedule_splice.py's parser also assumes) throws: a wrong splice would decode to the wrong picture with no error.
  Checked byte for byte against the play/<look>.mp4 that s24_hvc1.py writes, every look of both categories
  (test_splice.mjs). Plain script for the browser (window.TileSplice) and Node (module.exports), no dependencies.
*/
(function (root) {
'use strict';
const type = n => (n[0] >> 1) & 63;
const fail = m => { throw Error('tilesplice: ' + m); };

function units(b) {                                   // Annex B -> NAL units, as tiles.units
  const at = i => { for (; i + 2 < b.length; i++) if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) return i; return -1; };
  const out = [];
  for (let i = at(0); i >= 0;) {
    const j = at(i + 3);
    let e = j < 0 ? b.length : j;
    while (j >= 0 && e > i + 3 && b[e - 1] === 0) e--;   // the next start code's leading zero
    out.push(b.subarray(i + 3, e)); i = j;
  }
  return out;
}
function accessUnits(b) {                             // as tiles.access_units: a picture's first slice opens one
  const aus = []; let pre = [];
  for (const n of units(b)) {
    const t = type(n);
    if (t < 32) { if (n[2] & 0x80) { aus.push({ pre, vcl: [], post: [] }); pre = []; } if (!aus.length) fail('a slice before any picture'); aus[aus.length - 1].vcl.push(n); }
    else if (t === 40) aus[aus.length - 1].post.push(n);   // suffix SEI: this picture's
    else pre.push(n);                                 // VPS/SPS/PPS/AUD/prefix SEI: the next picture's
  }
  if (pre.length) fail('NAL units after the last picture');
  return aus;
}
function rbsp(n) {                                    // the payload without its 2-byte header and emulation prevention
  const o = new Uint8Array(n.length); let k = 0, z = 0;
  for (let i = 2; i < n.length; i++) { const v = n[i]; if (z >= 2 && v === 3) { z = 0; continue; } o[k++] = v; z = v === 0 ? z + 1 : 0; }
  return o.subarray(0, k);
}
function epb(p) {
  const o = new Uint8Array(p.length + (p.length >> 1) + 1); let k = 0, z = 0;
  for (const v of p) { if (z >= 2 && v <= 3) { o[k++] = 3; z = 0; } o[k++] = v; z = v === 0 ? z + 1 : 0; }
  return o.subarray(0, k);
}
function reader(d) {
  let p = 0;
  const bit = () => { if (p >= d.length * 8) fail('read past the end of a header'); const v = (d[p >> 3] >> (7 - (p & 7))) & 1; p++; return v; };
  const u = n => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
  const ue = () => { let z = 0; while (!bit()) z++; return 2 ** z - 1 + u(z); };
  return { u, ue, get p() { return p; } };
}
// header bits [0, a) + ue(k) + [b, e) + rbsp_stop/alignment bit + zeros, then the RBSP from byte `from` on
function rewrite(n, d, a, k, b, e, from) {
  const bits = [], get = i => (d[i >> 3] >> (7 - (i & 7))) & 1;
  for (let i = 0; i < a; i++) bits.push(get(i));
  const v = k + 1, w = 32 - Math.clz32(v);
  for (let i = 1; i < w; i++) bits.push(0);
  for (let i = w - 1; i >= 0; i--) bits.push((v >> i) & 1);
  for (let i = b; i < e; i++) bits.push(get(i));
  bits.push(1); while (bits.length % 8) bits.push(0);
  const rest = d.subarray(from), body = new Uint8Array(bits.length / 8 + rest.length);
  for (let i = 0; i < bits.length; i++) body[i >> 3] |= bits[i] << (7 - (i & 7));
  body.set(rest, bits.length / 8);
  const e2 = epb(body), out = new Uint8Array(2 + e2.length);
  out.set(n.subarray(0, 2)); out.set(e2, 2);
  return out;
}
function ppsWithId(n, k) {                            // as schedule_splice.pps_with_id: the id is the RBSP's first ue(v)
  const d = rbsp(n), r = reader(d); r.ue();
  let last = d.length * 8 - 1;
  while (last >= 0 && !((d[last >> 3] >> (7 - (last & 7))) & 1)) last--;   // rbsp_stop_one_bit
  return rewrite(n, d, 0, k, r.p, last, d.length);
}
function sliceWithPps(n, k, S) {                      // as schedule_splice.repps: parse Kvazaar's slice header, move the PPS id
  const t = type(n), d = rbsp(n), r = reader(d);
  const first = r.u(1);
  if (t >= 16 && t <= 23) r.u(1);                     // no_output_of_prior_pics_flag
  const a = r.p; r.ue(); const b = r.p;               // slice_pic_parameter_set_id
  if (!first) r.u(S.addrBits);
  const st = r.ue();
  if (t !== 19 && t !== 20) {
    r.u(S.pocBits);
    if (r.u(1)) fail('RPS taken from the SPS: not the layout this parser knows');
    const m = r.ue() + r.ue();
    for (let i = 0; i < m; i++) { r.ue(); r.u(1); }
  }
  r.u(2);                                             // SAO luma, chroma
  if (st !== 2) {
    if (r.u(1)) { r.ue(); if (st === 0) r.ue(); }     // num_ref_idx override
    if (st === 0) r.u(1);
    r.ue();                                           // five_minus_max_num_merge_cand
  }
  r.ue();                                             // slice_qp_delta (se: same bits)
  if (r.ue() !== 0) fail('entry points: more than one tile in a slice');
  const e = r.p;
  if (r.u(1) !== 1) fail('slice header: no alignment bit where expected');
  while (r.p % 8) if (r.u(1)) fail('slice header: bad alignment');
  return rewrite(n, d, a, k, b, e, r.p >> 3);
}
function spsInfo(n) {                                 // picture size, POC lsb bits and CTB size: what the slice parser needs
  const r = reader(rbsp(n));
  r.u(4); const sub = r.u(3); r.u(1);
  for (let i = 0; i < 3; i++) r.u(32);               // general profile, tier and level: 96 bits
  const pp = [], lp = [];
  for (let i = 0; i < sub; i++) { pp.push(r.u(1)); lp.push(r.u(1)); }
  if (sub) for (let i = sub; i < 8; i++) r.u(2);
  for (let i = 0; i < sub; i++) { if (pp[i]) { r.u(32); r.u(32); r.u(24); } if (lp[i]) r.u(8); }
  r.ue(); const cf = r.ue(); if (cf === 3) r.u(1);
  const pw = r.ue(), ph = r.ue(), win = r.u(1) ? [r.ue(), r.ue(), r.ue(), r.ue()] : [0, 0, 0, 0];
  const sx = cf === 1 || cf === 2 ? 2 : 1, sy = cf === 1 ? 2 : 1;
  r.ue(); r.ue();                                     // bit depths
  const pocBits = r.ue() + 4;
  for (let i = r.u(1) ? 0 : sub; i <= sub; i++) { r.ue(); r.ue(); r.ue(); }
  const ctb = 2 ** (r.ue() + 3 + r.ue());
  return { width: pw - sx * (win[0] + win[1]), height: ph - sy * (win[2] + win[3]), pocBits,
           addrBits: Math.ceil(Math.log2(Math.ceil(pw / ctb) * Math.ceil(ph / ctb))) };
}
const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
const u8 = x => x instanceof Uint8Array ? x : new Uint8Array(x);

function assembleLook(baseSharedBin, manifest, tilesBin, fps) {
  if (!(fps > 0)) fail('no fps');
  const A = accessUnits(u8(baseSharedBin)), T = u8(tilesBin), dv = new DataView(T.buffer, T.byteOffset, T.byteLength);
  if (T[0] !== 1) fail(`.tiles version ${T[0]}, expected 1`);
  const N = dv.getUint32(1), segs = Array.isArray(manifest && manifest.grid) ? manifest.grid : null;   // per-segment routes list their grids
  if (N !== A.length) fail(`.tiles has ${N} pictures, the base ${A.length}`);
  const vps = [], sps = [], pps = [], samples = [], sync = [];
  let o = 5, g = -1, S = null;
  for (let i = 0; i < N; i++) {
    const a = A[i], ps = a.pre.filter(n => type(n) >= 32 && type(n) <= 34);
    if (ps.some(n => type(n) === 34)) {               // a segment starts: its own encode, so its own parameter sets
      g++;
      if (segs && (!segs[g] || segs[g].frames[0] !== i)) fail(`segment ${g} starts at picture ${i}, the manifest says ${segs[g] && segs[g].frames[0]}`);
      for (const n of ps) {
        const t = type(n), keep = t === 32 ? vps : t === 33 ? sps : null;
        if (keep) { if (!keep.length) keep.push(n); else if (!same(keep[0], n)) fail(`segment ${g}: its ${t === 32 ? 'VPS' : 'SPS'} differs from segment 0's`); }
        else pps.push(ppsWithId(n, g));
      }
      if (pps.length !== g + 1) fail(`segment ${g} has ${pps.length - g} PPSs`);
    }
    if (g < 0) fail('the base does not start with its parameter sets');
    if (!S) { if (!sps.length || !vps.length) fail('no VPS or SPS'); S = spsInfo(sps[0]); }
    const vcl = a.vcl.slice(), mine = [];
    for (let c = T[o++]; c > 0; c--) {
      const k = T[o], len = dv.getUint32(o + 1);
      if (o + 5 + len > T.length) fail(`.tiles ends inside picture ${i}`);
      mine.push(k); vcl.splice(k, 0, T.subarray(o + 5, o + 5 + len)); o += 5 + len;
    }
    if (segs && mine.join() !== segs[g].set.join()) fail(`picture ${i}: the look brings tiles [${mine}], the manifest's segment ${g} replaces [${segs[g].set}]`);
    const nal = [...a.pre.filter(n => type(n) < 32 || type(n) > 34), ...vcl.map(n => sliceWithPps(n, g, S)), ...a.post];
    const s = new Uint8Array(nal.reduce((x, n) => x + 4 + n.length, 0)), sv = new DataView(s.buffer);
    let p = 0;
    for (const n of nal) { sv.setUint32(p, n.length); s.set(n, p + 4); p += 4 + n.length; }
    samples.push(s);
    if (type(vcl[0]) >= 16 && type(vcl[0]) <= 23) sync.push(i);
  }
  if (o !== T.length) fail(`.tiles has ${T.length - o} bytes after its last picture`);
  if (segs && segs.length !== g + 1) fail(`${g + 1} segments in the base, ${segs.length} in the manifest`);
  if (pps.length > 64) fail(`${pps.length} segments: hvc1 holds at most 64 PPS ids`);
  return { vps, sps, pps, samples, sync, width: S.width, height: S.height, fps };
}

const api = { assembleLook };
if (typeof module === 'object' && module.exports) module.exports = api; else root.TileSplice = api;
})(typeof self !== 'undefined' ? self : this);
