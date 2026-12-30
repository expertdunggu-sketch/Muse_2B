'use strict';
/* Parallel Hybrid LM (parallel_ssd) on-device inference engine.
   - GGUF v3 parser for the custom Q8_0 export (arch "parallel_ssd")
   - Llama-3.1 BPE tokenizer (from tokenizer_json embedded in the GGUF)
   - CPU reference forward (tests / tiny models)
   - WebGPU forward: Q8_0 matvec kernels, KV cache, recurrent SSD state
   Architecture (must match training code hybrid_block):
     x -> RMSNorm -> W_in [q|k|v|z|xBC|dt]
       q,k: QK-RMSNorm -> RoPE(half-split) -> GQA (SWA-384 / full every 4th + last)
       xBC: depthwise conv1d(k=4) -> SiLU -> [x_ssm|B|C]; dt=softplus(dt_raw+dt_bias)
            SSD recurrent: h = exp(dt*A)*h + dt*x (x) B ; y = C*h + D*x, A=-exp(A_log)
            gated RMSNorm(y, z)
       concat[attn, y] -> W_out -> +x
     x -> RMSNorm -> SwiGLU FFN -> +x
     final RMSNorm -> tied embedding logits
*/
const HybridEngine = (() => {

const SPECIAL = {
  begin_of_text: 128000, end_of_text: 128001, start_header_id: 128006,
  end_header_id: 128007, eom_id: 128008, eot_id: 128009, python_tag: 128010,
};
const DEFAULT_CFG = {
  vocab_size: 128256, dim: 2048, n_layers: 28, max_seq_len: 4096,
  n_heads: 16, n_kv_heads: 4, head_dim: 128, swa_window: 384, full_every: 4,
  d_inner: 2048, ssm_head_dim: 64, ssm_state: 128, ssm_groups: 4,
  conv_kernel: 4, ffn_dim: 6144, rope_theta: 500000,
};
function deriveCfg(c) {
  const cfg = Object.assign({}, DEFAULT_CFG, c);
  cfg.q_dim = cfg.n_heads * cfg.head_dim;
  cfg.kv_dim = cfg.n_kv_heads * cfg.head_dim;
  cfg.n_ssm_heads = cfg.d_inner / cfg.ssm_head_dim;
  cfg.bc_dim = cfg.ssm_groups * cfg.ssm_state;
  cfg.conv_dim = cfg.d_inner + 2 * cfg.bc_dim;
  cfg.in_proj_dim = cfg.q_dim + 2 * cfg.kv_dim + 2 * cfg.d_inner + 2 * cfg.bc_dim + cfg.n_ssm_heads;
  cfg.windows = [];
  for (let i = 0; i < cfg.n_layers; i++)
    cfg.windows.push(((i + 1) % cfg.full_every === 0 || i === cfg.n_layers - 1) ? 0 : cfg.swa_window);
  return cfg;
}
function f16ToF32(bits) {
  const sign = (bits >> 15) & 1, exp = (bits >> 10) & 0x1f, frac = bits & 0x3ff;
  if (exp === 0) return (sign ? -1 : 1) * (frac / 1024) * Math.pow(2, -14);
  if (exp === 31) return frac ? NaN : (sign ? -Infinity : Infinity);
  return (sign ? -1 : 1) * (1 + frac / 1024) * Math.pow(2, exp - 15);
}
const silu = x => x / (1 + Math.exp(-x));
const softplus = x => Math.log1p(Math.exp(-Math.abs(x))) + Math.max(x, 0);

/* ---------------- GGUF parsing ---------------- */
const GGUF_KV = { U8:0,I8:1,U16:2,I16:3,U32:4,I32:5,F32:6,BOOL:7,STRING:8,ARRAY:9,U64:10,I64:11,F64:12 };
const TENSOR_TYPE = { F32: 0, Q8_0: 8 };
class Reader {
  constructor(buf) { this.dv = new DataView(buf); this.u8 = new Uint8Array(buf); this.off = 0; }
  need(n) { if (this.off + n > this.u8.length) throw new Error('__NEED_MORE__'); }
  bytes(n) { this.need(n); const b = this.u8.subarray(this.off, this.off + n); this.off += n; return b; }
  u32() { this.need(4); const v = this.dv.getUint32(this.off, true); this.off += 4; return v; }
  u64() { this.need(8); const v = Number(this.dv.getBigUint64(this.off, true)); this.off += 8; return v; }
  str() { const n = this.u64(); return new TextDecoder().decode(this.bytes(n)); }
  kvValue(type) {
    switch (type) {
      case 0: case 1: { this.need(1); const v = type ? this.dv.getInt8(this.off) : this.dv.getUint8(this.off); this.off += 1; return v; }
      case 2: case 3: { this.need(2); const v = type === 2 ? this.dv.getUint16(this.off, true) : this.dv.getInt16(this.off, true); this.off += 2; return v; }
      case 4: return this.u32();
      case 5: { this.need(4); const v = this.dv.getInt32(this.off, true); this.off += 4; return v; }
      case 6: { this.need(4); const v = this.dv.getFloat32(this.off, true); this.off += 4; return v; }
      case 7: { this.need(1); const v = this.dv.getUint8(this.off) !== 0; this.off += 1; return v; }
      case 8: return this.str();
      case 9: { const et = this.u32(); const n = this.u64(); const a = []; for (let i = 0; i < n; i++) a.push(this.kvValue(et)); return a; }
      case 10: return this.u64();
      case 11: { this.need(8); const v = Number(this.dv.getBigInt64(this.off, true)); this.off += 8; return v; }
      case 12: { this.need(8); const v = this.dv.getFloat64(this.off, true); this.off += 8; return v; }
      default: throw new Error('알 수 없는 GGUF KV 타입: ' + type);
    }
  }
}
function parseGGUFHeader(buf) {
  const r = new Reader(buf);
  const magic = new TextDecoder().decode(r.bytes(4));
  if (magic !== 'GGUF') throw new Error('GGUF 파일이 아닙니다 (magic: ' + magic + ')');
  const version = r.u32();
  if (version !== 3) throw new Error('GGUF v3만 지원합니다 (파일 버전: ' + version + ')');
  const tensorCount = r.u64(), kvCount = r.u64();
  const kv = {};
  for (let i = 0; i < kvCount; i++) { const k = r.str(); const t = r.u32(); kv[k] = r.kvValue(t); }
  const tensors = [];
  for (let i = 0; i < tensorCount; i++) {
    const name = r.str(); const nd = r.u32(); const dims = [];
    for (let d = 0; d < nd; d++) dims.push(r.u64());
    const type = r.u32(); const offset = r.u64();
    tensors.push({ name, dims, shape: dims.slice().reverse(), type, offset });
  }
  const alignment = kv['general.alignment'] || 32;
  const dataStart = Math.ceil(r.off / alignment) * alignment;
  return { kv, tensors, dataStart, alignment };
}
function tensorByteSize(t) {
  const n = t.shape.reduce((a, b) => a * b, 1);
  if (t.type === TENSOR_TYPE.F32) return n * 4;
  if (t.type === TENSOR_TYPE.Q8_0) {
    const cols = t.shape[t.shape.length - 1];
    if (cols % 32 !== 0) throw new Error(t.name + ': Q8_0 열 수가 32의 배수가 아닙니다');
    return (n / 32) * 34;
  }
  throw new Error(t.name + ': 지원하지 않는 텐서 타입 ' + t.type + ' (F32/Q8_0만 가능)');
}
function cfgFromKV(kv) {
  const arch = kv['general.architecture'];
  if (arch !== 'parallel_ssd')
    throw new Error('아키텍처가 parallel_ssd가 아닙니다: ' + arch + ' — 이 앱은 Parallel Hybrid 전용 실행기입니다.');
  const c = {};
  for (const k of Object.keys(DEFAULT_CFG)) {
    const v = kv['parallel_ssd.cfg.' + k];
    if (v !== undefined) c[k] = v;
  }
  if (kv['general.rope.freq_base'] !== undefined) c.rope_theta = kv['general.rope.freq_base'];
  const cfg = deriveCfg(c);
  const meta = {
    name: kv['general.name'] || 'Parallel Hybrid LM',
    stage: kv['parallel_ssd.stage'] || '?',
    step: kv['parallel_ssd.step'] || 0,
    schema: kv['parallel_ssd.schema'] || 0,
    tokenizerSha: kv['parallel_ssd.tokenizer_sha256'] || '',
  };
  const special = Object.assign({}, SPECIAL);
  for (const k of Object.keys(SPECIAL)) {
    const v = kv['parallel_ssd.id.' + k];
    if (v !== undefined) special[k] = v;
  }
  return { cfg, meta, special };
}
function expectedTensors(cfg) {
  const D = cfg.dim, list = [];
  list.push(['token_embd.weight', [cfg.vocab_size, D], TENSOR_TYPE.Q8_0]);
  list.push(['output_norm.weight', [D], TENSOR_TYPE.F32]);
  const spec = {
    W_in: [[cfg.in_proj_dim, D], 8], W_out: [[D, cfg.q_dim + cfg.d_inner], 8],
    w_gate: [[cfg.ffn_dim, D], 8], w_up: [[cfg.ffn_dim, D], 8], w_down: [[D, cfg.ffn_dim], 8],
    norm_mixer: [[D], 0], norm_ffn: [[D], 0], q_norm: [[cfg.head_dim], 0], k_norm: [[cfg.head_dim], 0],
    ssm_norm: [[cfg.d_inner], 0], conv_w: [[cfg.conv_kernel, cfg.conv_dim], 0],
    conv_b: [[cfg.conv_dim], 0], dt_bias: [[cfg.n_ssm_heads], 0],
    D_skip: [[cfg.n_ssm_heads], 0], A_log: [[cfg.n_ssm_heads], 0],
  };
  for (let l = 0; l < cfg.n_layers; l++)
    for (const [n, [shape, type]] of Object.entries(spec)) list.push([`blk.${l}.${n}`, shape, type]);
  return list;
}
function validateTensors(header, cfg) {
  const byName = new Map(header.tensors.map(t => [t.name, t]));
  for (const [name, shape, type] of expectedTensors(cfg)) {
    const t = byName.get(name);
    if (!t) throw new Error('텐서가 없습니다: ' + name);
    if (t.type !== type) throw new Error(name + ': 타입 불일치 (기대 ' + type + ', 실제 ' + t.type + ')');
    if (t.shape.length !== shape.length || t.shape.some((s, i) => s !== shape[i]))
      throw new Error(name + ': 모양 불일치 (기대 [' + shape + '], 실제 [' + t.shape + '])');
    t.byteSize = tensorByteSize(t);
  }
  return byName;
}
/* source: { size, slice(start,end) -> Promise<ArrayBuffer> } */
function blobSource(blob) {
  return { size: blob.size, slice: (a, b) => blob.slice(a, b).arrayBuffer() };
}
function bytesSource(u8) {
  return { size: u8.length, slice: async (a, b) => u8.slice(a, b).buffer };
}
async function readHeader(source) {
  let want = Math.min(source.size, 16 * 1024 * 1024);
  for (;;) {
    const buf = await source.slice(0, want);
    try { return parseGGUFHeader(buf); }
    catch (e) {
      if (e.message === '__NEED_MORE__' && want < source.size) {
        want = Math.min(source.size, want * 2); continue;
      }
      if (e.message === '__NEED_MORE__') throw new Error('GGUF 헤더를 읽지 못했습니다 (파일이 잘렸을 수 있습니다)');
      throw e;
    }
  }
}
/* Repack one Q8_0 tensor [rows, cols] raw bytes -> {quants:Int8Array, scales:Float32Array, scaleBits:Uint16Array} */
function repackQ8CPU(raw, rows, cols) {
  const blocksPerRow = cols / 32, rowBytes = blocksPerRow * 34;
  const quants = new Int8Array(rows * cols);
  const scales = new Float32Array(rows * blocksPerRow);
  const scaleBits = new Uint16Array(rows * blocksPerRow);
  const u8 = new Uint8Array(raw);
  for (let r = 0; r < rows; r++) {
    const rowOff = r * rowBytes;
    for (let b = 0; b < blocksPerRow; b++) {
      const off = rowOff + b * 34, bi = r * blocksPerRow + b;
      const bits = u8[off] | (u8[off + 1] << 8);
      scaleBits[bi] = bits; scales[bi] = f16ToF32(bits);
      quants.set(u8.subarray(off + 2, off + 34), r * cols + b * 32);
    }
  }
  return { rows, cols, quants, scales, scaleBits };
}

/* ---------------- Tokenizer (Llama-3.1 BPE) ---------------- */
const LLAMA3_PATTERN = /(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;
function byteAlphabet() {
  const a = [];
  for (let i = 33; i <= 126; i++) a.push(i);
  for (let i = 161; i <= 172; i++) a.push(i);
  for (let i = 174; i <= 255; i++) a.push(i);
  const tab = new Map(a.map(i => [i, String.fromCharCode(i)]));
  let n = 0;
  for (let i = 0; i < 256; i++) if (!tab.has(i)) tab.set(i, String.fromCharCode(256 + (n++)));
  return tab;
}
class Tokenizer {
  constructor(tokenizerJson, byteVocabHex, special) {
    // 숫자 ID 기반 BPE: vocab/merge 문자열 맵을 유지하지 않아 iPhone 메모리 절약
    const tj = JSON.parse(tokenizerJson);
    const vocab = new Map(Object.entries(tj.model.vocab));
    this.byteToChar = byteAlphabet();
    this.byteId = new Uint32Array(256);
    for (let b = 0; b < 256; b++) this.byteId[b] = vocab.get(this.byteToChar.get(b));
    this.ranks = new Map();
    (tj.model.merges || []).forEach((m, rank) => {
      let a, b;
      if (Array.isArray(m)) { a = m[0]; b = m[1]; }
      else { const sp = m.indexOf(' '); a = m.slice(0, sp); b = m.slice(sp + 1); }
      const aId = vocab.get(a), bId = vocab.get(b), mergedId = vocab.get(a + b);
      if (aId === undefined || bId === undefined || mergedId === undefined) return;
      this.ranks.set(aId * 131072 + bId, rank * 131072 + mergedId);
    });
    this.special = special || SPECIAL;
    this.pieces = null;
    if (byteVocabHex) {
      const lines = byteVocabHex.split('\n');
      let total = 0;
      const offs = new Uint32Array(lines.length + 1);
      lines.forEach((h, i) => { offs[i] = total; total += h.length / 2; });
      offs[lines.length] = total;
      const data = new Uint8Array(total);
      lines.forEach((h, i) => {
        for (let j = 0; j < h.length / 2; j++) data[offs[i] + j] = parseInt(h.substr(j * 2, 2), 16);
      });
      this.pieces = { data, offs, count: lines.length };
    }
    this.cache = new Map();
    this.decoder = new TextDecoder('utf-8', { fatal: false });
  }
  bpe(bytes) {
    let word = Array.from(bytes, b => this.byteId[b]);
    while (word.length > 1) {
      let bestRank = Infinity, bestKey = -1, bestMerged = -1;
      for (let i = 0; i < word.length - 1; i++) {
        const key = word[i] * 131072 + word[i + 1];
        const v = this.ranks.get(key);
        if (v !== undefined) {
          const rank = Math.floor(v / 131072);
          if (rank < bestRank) { bestRank = rank; bestKey = key; bestMerged = v % 131072; }
        }
      }
      if (bestKey < 0) break;
      const merged = [];
      for (let i = 0; i < word.length;) {
        if (i < word.length - 1 && word[i] * 131072 + word[i + 1] === bestKey) {
          merged.push(bestMerged); i += 2;
        } else { merged.push(word[i]); i += 1; }
      }
      word = merged;
    }
    return word;
  }
  encode(text) {
    if (!text) return [];
    const ids = [];
    const enc = new TextEncoder();
    for (const m of text.matchAll(LLAMA3_PATTERN)) {
      const bytes = enc.encode(m[0]);
      let chunk = '';
      for (const b of bytes) chunk += this.byteToChar.get(b);
      let hit = this.cache.get(chunk);
      if (!hit) {
        hit = this.bpe(bytes);
        if (this.cache.size > 60000) this.cache.clear();
        this.cache.set(chunk, hit);
      }
      ids.push(...hit);
    }
    return ids;
  }
  pieceBytes(id) {
    if (this.pieces && id < this.pieces.count) return this.pieces.data.subarray(this.pieces.offs[id], this.pieces.offs[id + 1]);
    for (const [name, sid] of Object.entries(this.special))
      if (sid === id) return new TextEncoder().encode('<|' + name + '|>');
    return new Uint8Array(0);
  }
  decode(ids) {
    let total = 0; const parts = ids.map(id => { const p = this.pieceBytes(id); total += p.length; return p; });
    const all = new Uint8Array(total); let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    return new TextDecoder().decode(all);
  }
  /* streaming decode: feed ids one by one, returns newly completed text */
  makeStreamDecoder() {
    const dec = new TextDecoder('utf-8', { fatal: false });
    return {
      push: (id) => dec.decode(this.pieceBytes(id), { stream: true }),
      flush: () => dec.decode(),
    };
  }
}

/* ---------------- Sampler ---------------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sampleToken(logits, opts, recentIds, rng) {
  const { temperature = 0.7, topK = 40, topP = 0.9, repetitionPenalty = 1.0 } = opts || {};
  const n = logits.length;
  const work = new Float32Array(logits);
  if (repetitionPenalty && repetitionPenalty !== 1.0 && recentIds && recentIds.length) {
    const seen = new Set(recentIds.slice(-256));
    for (const id of seen) if (id < n) work[id] = work[id] > 0 ? work[id] / repetitionPenalty : work[id] * repetitionPenalty;
  }
  if (!temperature || temperature <= 0) {
    let best = 0;
    for (let i = 1; i < n; i++) if (work[i] > work[best]) best = i;
    return best;
  }
  let cand;
  if (topK > 0 && topK < n) {
    const copy = new Float32Array(work);
    // quickselect threshold for topK-th largest
    let lo = 0, hi = n - 1; const k = n - topK;
    while (lo < hi) {
      const pivot = copy[(lo + hi) >> 1]; let i = lo, j = hi;
      while (i <= j) {
        while (copy[i] < pivot) i++;
        while (copy[j] > pivot) j--;
        if (i <= j) { const t = copy[i]; copy[i] = copy[j]; copy[j] = t; i++; j--; }
      }
      if (k <= j) hi = j; else if (k >= i) lo = i; else break;
    }
    const thr = copy[k];
    cand = [];
    for (let i = 0; i < n; i++) if (work[i] >= thr) cand.push(i);
    cand.sort((a, b) => work[b] - work[a]);
    cand = cand.slice(0, Math.max(topK, 1));
  } else {
    cand = Array.from({ length: n }, (_, i) => i).sort((a, b) => work[b] - work[a]).slice(0, 512);
  }
  const max = work[cand[0]];
  let sum = 0; const probs = new Float64Array(cand.length);
  for (let i = 0; i < cand.length; i++) { probs[i] = Math.exp((work[cand[i]] - max) / temperature); sum += probs[i]; }
  let cum = 0, cut = cand.length;
  if (topP > 0 && topP < 1) {
    for (let i = 0; i < cand.length; i++) { cum += probs[i] / sum; if (cum >= topP) { cut = i + 1; break; } }
  }
  let cutSum = 0;
  for (let i = 0; i < cut; i++) cutSum += probs[i];
  let r = (rng ? rng() : Math.random()) * cutSum;
  for (let i = 0; i < cut; i++) { r -= probs[i]; if (r <= 0) return cand[i]; }
  return cand[cut - 1];
}

/* ---------------- CPU reference engine ---------------- */
class CpuEngine {
  constructor(cfg, meta, special, tensors) {
    this.cfg = cfg; this.meta = meta; this.special = special; this.t = tensors;
    this.kind = 'cpu'; this.ctxLen = cfg.max_seq_len;
    this.reset();
  }
  static async load(source, onProgress) {
    const header = await readHeader(source);
    const { cfg, meta, special } = cfgFromKV(header.kv);
    const byName = validateTensors(header, cfg);
    const tensors = {};
    const names = [...byName.keys()];
    for (let i = 0; i < names.length; i++) {
      const t = byName.get(names[i]);
      const raw = await source.slice(header.dataStart + t.offset, header.dataStart + t.offset + t.byteSize);
      if (t.type === TENSOR_TYPE.Q8_0) tensors[t.name] = repackQ8CPU(raw, t.shape[0], t.shape[1]);
      else tensors[t.name] = new Float32Array(raw);
      if (onProgress) onProgress((i + 1) / names.length, t.name);
    }
    const eng = new CpuEngine(cfg, meta, special, tensors);
    eng.tokenizer = new Tokenizer(header.kv['parallel_ssd.tokenizer_json'], header.kv['parallel_ssd.byte_vocab_hex'], special);
    return eng;
  }
  reset() {
    const cfg = this.cfg;
    this.pos = 0;
    this.kvK = []; this.kvV = []; this.ssm = []; this.convHist = [];
    for (let l = 0; l < cfg.n_layers; l++) {
      const cap = cfg.windows[l] > 0 ? cfg.windows[l] : this.ctxLen;
      this.kvK.push(new Float32Array(cap * cfg.kv_dim));
      this.kvV.push(new Float32Array(cap * cfg.kv_dim));
      this.ssm.push(new Float32Array(cfg.n_ssm_heads * cfg.ssm_head_dim * cfg.ssm_state));
      this.convHist.push(new Float32Array(cfg.conv_kernel * cfg.conv_dim));
    }
  }
  matvec(w, x, out, outOff = 0, addResidual = null) {
    const { rows, cols, quants, scales } = w, blocks = cols / 32;
    for (let r = 0; r < rows; r++) {
      let acc = 0; const qBase = r * cols, sBase = r * blocks;
      for (let b = 0; b < blocks; b++) {
        const s = scales[sBase + b]; let dot = 0; const qb = qBase + b * 32, xb = b * 32;
        for (let j = 0; j < 32; j++) dot += quants[qb + j] * x[xb + j];
        acc += s * dot;
      }
      out[outOff + r] = acc + (addResidual ? addResidual[outOff + r] : 0);
    }
  }
  rmsNorm(x, scale, out) {
    const n = scale.length; let ss = 0;
    for (let i = 0; i < n; i++) ss += x[i] * x[i];
    const inv = 1 / Math.sqrt(ss / n + 1e-6);
    for (let i = 0; i < n; i++) out[i] = x[i] * inv * scale[i];
  }
  async forward(token, wantLogits) {
    const cfg = this.cfg, t = this.t, pos = this.pos;
    if (pos >= this.ctxLen) throw new Error('컨텍스트 한계(' + this.ctxLen + ')에 도달했습니다');
    const D = cfg.dim, emb = t['token_embd.weight'];
    let x = new Float32Array(D);
    { const blocks = D / 32;
      for (let b = 0; b < blocks; b++) {
        const s = emb.scales[token * blocks + b];
        for (let j = 0; j < 32; j++) x[b * 32 + j] = emb.quants[token * D + b * 32 + j] * s;
      } }
    const h = new Float32Array(D), proj = new Float32Array(cfg.in_proj_dim);
    const merged = new Float32Array(cfg.q_dim + cfg.d_inner);
    for (let l = 0; l < cfg.n_layers; l++) {
      const p = n => t[`blk.${l}.${n}`];
      this.rmsNorm(x, p('norm_mixer'), h);
      this.matvec(p('W_in'), h, proj);
      const qOff = 0, kOff = cfg.q_dim, vOff = kOff + cfg.kv_dim, zOff = vOff + cfg.kv_dim;
      const xbcOff = zOff + cfg.d_inner, dtOff = xbcOff + cfg.conv_dim;
      // attention
      const hd = cfg.head_dim, half = hd / 2;
      const q = new Float32Array(cfg.q_dim), k = new Float32Array(cfg.kv_dim);
      const rope = (src, srcOff, dst, heads, normScale) => {
        for (let head = 0; head < heads; head++) {
          let ss = 0; const base = srcOff + head * hd;
          for (let d = 0; d < hd; d++) ss += src[base + d] * src[base + d];
          const inv = 1 / Math.sqrt(ss / hd + 1e-6);
          for (let i = 0; i < half; i++) {
            const ang = pos * Math.pow(cfg.rope_theta, -2 * i / hd);
            const c = Math.cos(ang), s = Math.sin(ang);
            const a = src[base + i] * inv * normScale[i];
            const b = src[base + i + half] * inv * normScale[i + half];
            dst[head * hd + i] = a * c - b * s;
            dst[head * hd + i + half] = b * c + a * s;
          }
        }
      };
      rope(proj, qOff, q, cfg.n_heads, p('q_norm'));
      rope(proj, kOff, k, cfg.n_kv_heads, p('k_norm'));
      const win = cfg.windows[l], cap = win > 0 ? win : this.ctxLen, slot = pos % cap;
      this.kvK[l].set(k, slot * cfg.kv_dim);
      this.kvV[l].set(proj.subarray(vOff, vOff + cfg.kv_dim), slot * cfg.kv_dim);
      const start = win > 0 ? Math.max(0, pos + 1 - win) : 0;
      const group = cfg.n_heads / cfg.n_kv_heads, scale = 1 / Math.sqrt(hd);
      for (let head = 0; head < cfg.n_heads; head++) {
        const kvHead = Math.floor(head / group);
        const scores = [];
        let max = -Infinity;
        for (let s = start; s <= pos; s++) {
          let dot = 0; const kb = (s % cap) * cfg.kv_dim + kvHead * hd;
          for (let d = 0; d < hd; d++) dot += q[head * hd + d] * this.kvK[l][kb + d];
          dot *= scale; scores.push(dot); if (dot > max) max = dot;
        }
        let sum = 0; const probs = scores.map(v => { const e = Math.exp(v - max); sum += e; return e; });
        for (let d = 0; d < hd; d++) {
          let acc = 0;
          for (let si = 0; si < probs.length; si++) {
            const s = start + si;
            acc += (probs[si] / sum) * this.kvV[l][(s % cap) * cfg.kv_dim + kvHead * hd + d];
          }
          merged[head * hd + d] = acc;
        }
      }
      // SSM branch
      const convW = p('conv_w'), convB = p('conv_b'), hist = this.convHist[l], K = cfg.conv_kernel;
      const convOut = new Float32Array(cfg.conv_dim);
      for (let c = 0; c < cfg.conv_dim; c++) {
        const cur = proj[xbcOff + c];
        hist[(pos % K) * cfg.conv_dim + c] = cur;
        let acc = convB[c];
        for (let kk = 0; kk < K; kk++) {
          const tt = pos - (K - 1) + kk;
          const val = tt < 0 ? 0 : (kk === K - 1 ? cur : hist[(tt % K) * cfg.conv_dim + c]);
          acc += convW[kk * cfg.conv_dim + c] * val;
        }
        convOut[c] = silu(acc);
      }
      const H = cfg.n_ssm_heads, P = cfg.ssm_head_dim, N = cfg.ssm_state, G = cfg.ssm_groups, R = H / G;
      const y = new Float32Array(cfg.d_inner), state = this.ssm[l];
      for (let head = 0; head < H; head++) {
        const g = Math.floor(head / R);
        const dt = softplus(proj[dtOff + head] + p('dt_bias')[head]);
        const decay = Math.exp(dt * -Math.exp(p('A_log')[head]));
        const sBase = head * P * N;
        for (let pp = 0; pp < P; pp++)
          for (let n = 0; n < N; n++) {
            const idx = sBase + pp * N + n;
            state[idx] = decay * state[idx] + dt * convOut[head * P + pp] * convOut[cfg.d_inner + g * N + n];
          }
        for (let pp = 0; pp < P; pp++) {
          let acc = 0;
          for (let n = 0; n < N; n++) acc += convOut[cfg.d_inner + G * N + g * N + n] * state[sBase + pp * N + n];
          y[head * P + pp] = acc + p('D_skip')[head] * convOut[head * P + pp];
        }
      }
      // gated RMSNorm(y, z) -> merged[q_dim:]
      { let ss = 0; const gated = new Float32Array(cfg.d_inner);
        for (let i = 0; i < cfg.d_inner; i++) { gated[i] = y[i] * silu(proj[zOff + i]); ss += gated[i] * gated[i]; }
        const inv = 1 / Math.sqrt(ss / cfg.d_inner + 1e-6), sc = p('ssm_norm');
        for (let i = 0; i < cfg.d_inner; i++) merged[cfg.q_dim + i] = gated[i] * inv * sc[i];
      }
      const xNew = new Float32Array(D);
      this.matvec(p('W_out'), merged, xNew, 0, x);
      x = xNew;
      // FFN
      this.rmsNorm(x, p('norm_ffn'), h);
      const gate = new Float32Array(cfg.ffn_dim), up = new Float32Array(cfg.ffn_dim), act = new Float32Array(cfg.ffn_dim);
      this.matvec(p('w_gate'), h, gate);
      this.matvec(p('w_up'), h, up);
      for (let i = 0; i < cfg.ffn_dim; i++) act[i] = silu(gate[i]) * up[i];
      const xNew2 = new Float32Array(D);
      this.matvec(p('w_down'), act, xNew2, 0, x);
      x = xNew2;
    }
    this.pos++;
    if (!wantLogits) return null;
    this.rmsNorm(x, t['output_norm.weight'], h);
    const logits = new Float32Array(cfg.vocab_size);
    this.matvec(emb, h, logits);
    return logits;
  }
}

/* ---------------- WebGPU engine ---------------- */
const WGSL = {};
WGSL.repack = /* wgsl */`
struct Params { blocksPerRow: u32, rows: u32, rowBytes: u32, totalPairs: u32 };
@group(0) @binding(0) var<storage, read> raw: array<u32>;
@group(0) @binding(1) var<storage, read_write> quants: array<u32>;
@group(0) @binding(2) var<storage, read_write> scales: array<u32>;
@group(0) @binding(3) var<uniform> P: Params;
fn loadU32(off: u32) -> u32 {
  let idx = off >> 2u; let sh = (off & 3u) * 8u;
  if (sh == 0u) { return raw[idx]; }
  return (raw[idx] >> sh) | (raw[idx + 1u] << (32u - sh));
}
fn loadU16(off: u32) -> u32 {
  let v = loadU32(off);
  return v & 0xffffu;
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let pair = gid.x;
  if (pair >= P.totalPairs) { return; }
  let pairsPerRow = P.blocksPerRow / 2u;
  let row = pair / pairsPerRow;
  let b0 = (pair % pairsPerRow) * 2u;
  var scalePair = 0u;
  for (var bb = 0u; bb < 2u; bb++) {
    let b = b0 + bb;
    let off = row * P.rowBytes + b * 34u;
    scalePair |= loadU16(off) << (bb * 16u);
    let qBase = (row * P.blocksPerRow + b) * 8u;
    for (var j = 0u; j < 8u; j++) {
      quants[qBase + j] = loadU32(off + 2u + j * 4u);
    }
  }
  scales[pair] = scalePair;
}`;
WGSL.matvec = /* wgsl */`
struct Params { rows: u32, blocksPerRow: u32, inOff4: u32, outOff: u32, cols: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> quants: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<u32>;
@group(0) @binding(2) var<storage, read> x: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> out: array<f32>;
@group(0) @binding(4) var<uniform> P: Params;
var<workgroup> shMem: array<f32, 256>;
var<workgroup> shX: array<f32, 2048>;
fn i8f(u: u32, s: u32) -> f32 {
  let v = i32((u >> s) & 0xffu);
  return f32(select(v, v - 256, v > 127));
}
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  let rowInWg = tid / 64u;
  let lane = tid % 64u;
  let row = wid.x * 4u + rowInWg;
  let useShared = P.cols <= 2048u;
  if (useShared) {
    for (var i4 = tid; i4 < P.cols / 4u; i4 += 256u) {
      let v = x[P.inOff4 + i4];
      shX[i4 * 4u] = v.x; shX[i4 * 4u + 1u] = v.y; shX[i4 * 4u + 2u] = v.z; shX[i4 * 4u + 3u] = v.w;
    }
    workgroupBarrier();
  }
  var acc = 0.0;
  if (row < P.rows) {
    for (var b = lane; b < P.blocksPerRow; b += 64u) {
      let bi = row * P.blocksPerRow + b;
      let scale = unpack2x16float(scales[bi >> 1u])[bi & 1u];
      let qBase = bi * 8u;
      var dot = 0.0;
      if (useShared) {
        let xBase = b * 32u;
        for (var j = 0u; j < 8u; j++) {
          let u = quants[qBase + j];
          dot += i8f(u, 0u) * shX[xBase + j * 4u] + i8f(u, 8u) * shX[xBase + j * 4u + 1u]
               + i8f(u, 16u) * shX[xBase + j * 4u + 2u] + i8f(u, 24u) * shX[xBase + j * 4u + 3u];
        }
      } else {
        let xBase = P.inOff4 + b * 8u;
        for (var j = 0u; j < 8u; j++) {
          let u = quants[qBase + j];
          let xv = x[xBase + j];
          dot += i8f(u, 0u) * xv.x + i8f(u, 8u) * xv.y + i8f(u, 16u) * xv.z + i8f(u, 24u) * xv.w;
        }
      }
      acc += scale * dot;
    }
  }
  shMem[tid] = acc;
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (lane < stride) { shMem[tid] += shMem[tid + stride]; }
    workgroupBarrier();
  }
  if (lane == 0u && row < P.rows) {
    out[P.outOff + row] = shMem[tid];
  }
}`;
WGSL.embed = /* wgsl */`
struct Params { dim: u32, blocksPerRow: u32, row: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> quants: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<u32>;
@group(0) @binding(2) var<storage, read_write> out: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
fn i8f(u: u32, s: u32) -> f32 {
  let v = i32((u >> s) & 0xffu);
  return f32(select(v, v - 256, v > 127));
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = gid.x;
  if (b >= P.blocksPerRow) { return; }
  let bi = P.row * P.blocksPerRow + b;
  let scale = unpack2x16float(scales[bi >> 1u])[bi & 1u];
  let qBase = bi * 8u;
  for (var j = 0u; j < 8u; j++) {
    let u = quants[qBase + j];
    let o = b * 32u + j * 4u;
    out[o] = i8f(u, 0u) * scale;
    out[o + 1u] = i8f(u, 8u) * scale;
    out[o + 2u] = i8f(u, 16u) * scale;
    out[o + 3u] = i8f(u, 24u) * scale;
  }
}`;
WGSL.rmsnorm = /* wgsl */`
struct Params { dim: u32, inOff: u32, outOff: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read> scale: array<f32>;
@group(0) @binding(2) var<storage, read_write> out: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
var<workgroup> shMem: array<f32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  var ss = 0.0;
  for (var i = tid; i < P.dim; i += 256u) { let v = x[P.inOff + i]; ss += v * v; }
  shMem[tid] = ss;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (tid < stride) { shMem[tid] += shMem[tid + stride]; }
    workgroupBarrier();
  }
  let inv = inverseSqrt(shMem[0] / f32(P.dim) + 1e-6);
  for (var i = tid; i < P.dim; i += 256u) { out[P.outOff + i] = x[P.inOff + i] * inv * scale[i]; }
}`;
WGSL.gatedNorm = /* wgsl */`
struct Params { dim: u32, zOff: u32, outOff: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> y: array<f32>;
@group(0) @binding(1) var<storage, read> proj: array<f32>;
@group(0) @binding(2) var<storage, read> scale: array<f32>;
@group(0) @binding(3) var<storage, read_write> out: array<f32>;
@group(0) @binding(4) var<uniform> P: Params;
var<workgroup> shMem: array<f32, 256>;
fn silu(v: f32) -> f32 { return v / (1.0 + exp(-v)); }
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  var ss = 0.0;
  for (var i = tid; i < P.dim; i += 256u) {
    let g = y[i] * silu(proj[P.zOff + i]);
    ss += g * g;
  }
  shMem[tid] = ss;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (tid < stride) { shMem[tid] += shMem[tid + stride]; }
    workgroupBarrier();
  }
  let inv = inverseSqrt(shMem[0] / f32(P.dim) + 1e-6);
  for (var i = tid; i < P.dim; i += 256u) {
    out[P.outOff + i] = y[i] * silu(proj[P.zOff + i]) * inv * scale[i];
  }
}`;
WGSL.qkRopeKv = /* wgsl */`
struct Params { nHeads: u32, kvHeads: u32, headDim: u32, qOff: u32, kOff: u32, vOff: u32,
                cacheOff: u32, capSlots: u32, kvDim: u32, theta: f32, pad0: u32, pad1: u32 };
struct Dyn { pos: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> proj: array<f32>;
@group(0) @binding(1) var<storage, read> qNorm: array<f32>;
@group(0) @binding(2) var<storage, read> kNorm: array<f32>;
@group(0) @binding(3) var<storage, read_write> qOut: array<f32>;
@group(0) @binding(4) var<storage, read_write> kCache: array<f32>;
@group(0) @binding(5) var<storage, read_write> vCache: array<f32>;
@group(0) @binding(6) var<uniform> P: Params;
@group(0) @binding(7) var<uniform> D: Dyn;
var<workgroup> invQ: array<f32, 64>;
var<workgroup> invK: array<f32, 64>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x; let hd = P.headDim; let half = hd / 2u;
  if (tid < P.nHeads) {
    var ss = 0.0; let base = P.qOff + tid * hd;
    for (var d = 0u; d < hd; d++) { let v = proj[base + d]; ss += v * v; }
    invQ[tid] = inverseSqrt(ss / f32(hd) + 1e-6);
  }
  if (tid < P.kvHeads) {
    var ss = 0.0; let base = P.kOff + tid * hd;
    for (var d = 0u; d < hd; d++) { let v = proj[base + d]; ss += v * v; }
    invK[tid] = inverseSqrt(ss / f32(hd) + 1e-6);
  }
  workgroupBarrier();
  let posF = f32(D.pos);
  let qTotal = P.nHeads * hd;
  for (var idx = tid; idx < qTotal; idx += 256u) {
    let head = idx / hd; let d = idx % hd; let i = d % half;
    let ang = posF * pow(P.theta, -2.0 * f32(i) / f32(hd));
    let c = cos(ang); let s = sin(ang);
    let base = P.qOff + head * hd;
    let a = proj[base + i] * invQ[head] * qNorm[i];
    let b = proj[base + i + half] * invQ[head] * qNorm[i + half];
    qOut[idx] = select(b * c + a * s, a * c - b * s, d < half);
  }
  let slot = D.pos % P.capSlots;
  let cacheBase = P.cacheOff + slot * P.kvDim;
  let kTotal = P.kvHeads * hd;
  for (var idx = tid; idx < kTotal; idx += 256u) {
    let head = idx / hd; let d = idx % hd; let i = d % half;
    let ang = posF * pow(P.theta, -2.0 * f32(i) / f32(hd));
    let c = cos(ang); let s = sin(ang);
    let base = P.kOff + head * hd;
    let a = proj[base + i] * invK[head] * kNorm[i];
    let b = proj[base + i + half] * invK[head] * kNorm[i + half];
    kCache[cacheBase + idx] = select(b * c + a * s, a * c - b * s, d < half);
  }
  for (var idx = tid; idx < P.kvDim; idx += 256u) {
    vCache[cacheBase + idx] = proj[P.vOff + idx];
  }
}`;
WGSL.attnScores = /* wgsl */`
struct Params { headDim: u32, kvHeads: u32, group: u32, kvDim: u32, cacheOff: u32,
                capSlots: u32, window: u32, ctxStride: u32, scale: f32, pad0: u32, pad1: u32, pad2: u32 };
struct Dyn { pos: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> qOut: array<f32>;
@group(0) @binding(1) var<storage, read> kCache: array<f32>;
@group(0) @binding(2) var<storage, read_write> scores: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
@group(0) @binding(4) var<uniform> D: Dyn;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x; let r = wid.y * 128u + lid.x;
  let len = select(D.pos + 1u, P.window, P.window > 0u && D.pos + 1u > P.window);
  if (r >= len) { return; }
  let start = D.pos + 1u - len;
  let s = start + r;
  let kvHead = head / P.group;
  let kBase = P.cacheOff + (s % P.capSlots) * P.kvDim + kvHead * P.headDim;
  let qBase = head * P.headDim;
  var dot = 0.0;
  for (var d = 0u; d < P.headDim; d++) { dot += qOut[qBase + d] * kCache[kBase + d]; }
  scores[head * P.ctxStride + r] = dot * P.scale;
}`;
WGSL.attnSoftmax = /* wgsl */`
struct Params { window: u32, ctxStride: u32, pad0: u32, pad1: u32 };
struct Dyn { pos: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read_write> scores: array<f32>;
@group(0) @binding(1) var<storage, read_write> stats: array<f32>;
@group(0) @binding(2) var<uniform> P: Params;
@group(0) @binding(3) var<uniform> D: Dyn;
var<workgroup> shMem: array<f32, 128>;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x; let tid = lid.x;
  let len = select(D.pos + 1u, P.window, P.window > 0u && D.pos + 1u > P.window);
  let base = head * P.ctxStride;
  var mx = -1e30;
  for (var r = tid; r < len; r += 128u) { mx = max(mx, scores[base + r]); }
  shMem[tid] = mx;
  workgroupBarrier();
  for (var stride = 64u; stride > 0u; stride >>= 1u) {
    if (tid < stride) { shMem[tid] = max(shMem[tid], shMem[tid + stride]); }
    workgroupBarrier();
  }
  let gmax = shMem[0];
  workgroupBarrier();
  var sum = 0.0;
  for (var r = tid; r < len; r += 128u) { sum += exp(scores[base + r] - gmax); }
  shMem[tid] = sum;
  workgroupBarrier();
  for (var stride = 64u; stride > 0u; stride >>= 1u) {
    if (tid < stride) { shMem[tid] += shMem[tid + stride]; }
    workgroupBarrier();
  }
  let gsum = shMem[0];
  if (tid == 0u) { stats[head * 2u] = gmax; stats[head * 2u + 1u] = gsum; }
  // overwrite scores with probabilities for the AV kernel
  for (var r = tid; r < len; r += 128u) { scores[base + r] = exp(scores[base + r] - gmax) / gsum; }
}`;
WGSL.attnAV = /* wgsl */`
struct Params { headDim: u32, group: u32, kvDim: u32, cacheOff: u32, capSlots: u32,
                window: u32, ctxStride: u32, pad: u32 };
struct Dyn { pos: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> probs: array<f32>;
@group(0) @binding(1) var<storage, read> vCache: array<f32>;
@group(0) @binding(2) var<storage, read_write> merged: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
@group(0) @binding(4) var<uniform> D: Dyn;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x; let tid = lid.x;
  let len = select(D.pos + 1u, P.window, P.window > 0u && D.pos + 1u > P.window);
  let start = D.pos + 1u - len;
  let kvHead = head / P.group;
  let pBase = head * P.ctxStride;
  for (var d = tid; d < P.headDim; d += 128u) {
    var acc = 0.0;
    for (var r = 0u; r < len; r++) {
      let s = start + r;
      acc += probs[pBase + r] * vCache[P.cacheOff + (s % P.capSlots) * P.kvDim + kvHead * P.headDim + d];
    }
    merged[head * P.headDim + d] = acc;
  }
}`;
WGSL.conv = /* wgsl */`
struct Params { convDim: u32, xbcOff: u32, histOff: u32, kernel: u32 };
struct Dyn { pos: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> proj: array<f32>;
@group(0) @binding(1) var<storage, read> convW: array<f32>;
@group(0) @binding(2) var<storage, read> convB: array<f32>;
@group(0) @binding(3) var<storage, read_write> hist: array<f32>;
@group(0) @binding(4) var<storage, read_write> convOut: array<f32>;
@group(0) @binding(5) var<uniform> P: Params;
@group(0) @binding(6) var<uniform> D: Dyn;
fn silu(v: f32) -> f32 { return v / (1.0 + exp(-v)); }
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let c = gid.x;
  if (c >= P.convDim) { return; }
  let cur = proj[P.xbcOff + c];
  hist[P.histOff + (D.pos % P.kernel) * P.convDim + c] = cur;
  var acc = convB[c];
  for (var kk = 0u; kk < P.kernel; kk++) {
    let t = i32(D.pos) - i32(P.kernel - 1u) + i32(kk);
    var val = 0.0;
    if (t >= 0) {
      if (kk == P.kernel - 1u) { val = cur; }
      else { val = hist[P.histOff + (u32(t) % P.kernel) * P.convDim + c]; }
    }
    acc += convW[kk * P.convDim + c] * val;
  }
  convOut[c] = silu(acc);
}`;
WGSL.ssm = /* wgsl */`
struct Params { Pdim: u32, N: u32, G: u32, heads: u32, dInner: u32, stateOff: u32, dtOff: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> convOut: array<f32>;
@group(0) @binding(1) var<storage, read> proj: array<f32>;
@group(0) @binding(2) var<storage, read> dtBias: array<f32>;
@group(0) @binding(3) var<storage, read> aLog: array<f32>;
@group(0) @binding(4) var<storage, read> dSkip: array<f32>;
@group(0) @binding(5) var<storage, read_write> state: array<f32>;
@group(0) @binding(6) var<storage, read_write> y: array<f32>;
@group(0) @binding(7) var<uniform> P: Params;
var<workgroup> shDecay: f32;
var<workgroup> shDt: f32;
fn softplus(v: f32) -> f32 { return log(1.0 + exp(-abs(v))) + max(v, 0.0); }
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let head = wid.x; let tid = lid.x;
  let R = P.heads / P.G;
  let g = head / R;
  if (tid == 0u) {
    let dt = softplus(proj[P.dtOff + head] + dtBias[head]);
    shDt = dt;
    shDecay = exp(dt * -exp(aLog[head]));
  }
  workgroupBarrier();
  let decay = shDecay; let dt = shDt;
  let sBase = P.stateOff + head * P.Pdim * P.N;
  let total = P.Pdim * P.N;
  for (var idx = tid; idx < total; idx += 256u) {
    let pp = idx / P.N; let n = idx % P.N;
    state[sBase + idx] = decay * state[sBase + idx]
      + dt * convOut[head * P.Pdim + pp] * convOut[P.dInner + g * P.N + n];
  }
  storageBarrier();
  workgroupBarrier();
  for (var pp = tid; pp < P.Pdim; pp += 256u) {
    var acc = 0.0;
    for (var n = 0u; n < P.N; n++) {
      acc += convOut[P.dInner + P.G * P.N + g * P.N + n] * state[sBase + pp * P.N + n];
    }
    y[head * P.Pdim + pp] = acc + dSkip[head] * convOut[head * P.Pdim + pp];
  }
}`;
WGSL.siluMul = /* wgsl */`
struct Params { n: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> gate: array<f32>;
@group(0) @binding(1) var<storage, read> up: array<f32>;
@group(0) @binding(2) var<storage, read_write> act: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
fn silu(v: f32) -> f32 { return v / (1.0 + exp(-v)); }
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  act[i] = silu(gate[i]) * up[i];
}`;

WGSL.repackQ4 = /* wgsl */`
struct Params { blocksPerRow: u32, rows: u32, rowBytes: u32, totalPairs: u32 };
@group(0) @binding(0) var<storage, read> raw: array<u32>;
@group(0) @binding(1) var<storage, read_write> quants: array<u32>;
@group(0) @binding(2) var<storage, read_write> scales: array<u32>;
@group(0) @binding(3) var<uniform> P: Params;
fn loadU32(off: u32) -> u32 {
  let idx = off >> 2u; let sh = (off & 3u) * 8u;
  if (sh == 0u) { return raw[idx]; }
  return (raw[idx] >> sh) | (raw[idx + 1u] << (32u - sh));
}
fn i8f(u: u32, s: u32) -> f32 {
  let v = i32((u >> s) & 0xffu);
  return f32(select(v, v - 256, v > 127));
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let pair = gid.x;
  if (pair >= P.totalPairs) { return; }
  let pairsPerRow = P.blocksPerRow / 2u;
  let row = pair / pairsPerRow;
  let b0 = (pair % pairsPerRow) * 2u;
  var scalePair = 0u;
  for (var bb = 0u; bb < 2u; bb++) {
    let b = b0 + bb;
    let off = row * P.rowBytes + b * 34u;
    let s8 = unpack2x16float(loadU32(off) & 0xffffu).x;
    var vals: array<f32, 32>;
    var maxAbs = 0.0;
    for (var j = 0u; j < 8u; j++) {
      let u = loadU32(off + 2u + j * 4u);
      for (var k = 0u; k < 4u; k++) {
        let v = i8f(u, k * 8u) * s8;
        vals[j * 4u + k] = v;
        maxAbs = max(maxAbs, abs(v));
      }
    }
    var s4 = maxAbs / 7.0;
    if (s4 == 0.0) { s4 = 1.0; }
    scalePair |= (pack2x16float(vec2<f32>(s4, s4)) & 0xffffu) << (bb * 16u);
    let qBase = (row * P.blocksPerRow + b) * 4u;
    for (var j = 0u; j < 4u; j++) {
      var packed = 0u;
      for (var k = 0u; k < 8u; k++) {
        let q = clamp(round(vals[j * 8u + k] / s4), -8.0, 7.0);
        packed |= (u32(i32(q) + 8) & 0xfu) << (k * 4u);
      }
      quants[qBase + j] = packed;
    }
  }
  scales[pair] = scalePair;
}`;
WGSL.matvecQ4 = /* wgsl */`
struct Params { rows: u32, blocksPerRow: u32, inOff4: u32, outOff: u32, cols: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> quants: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<u32>;
@group(0) @binding(2) var<storage, read> x: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> out: array<f32>;
@group(0) @binding(4) var<uniform> P: Params;
var<workgroup> shMem: array<f32, 256>;
var<workgroup> shX: array<f32, 2048>;
fn i4f(u: u32, s: u32) -> f32 {
  return f32((u >> s) & 0xfu) - 8.0;
}
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  let rowInWg = tid / 64u;
  let lane = tid % 64u;
  let row = wid.x * 4u + rowInWg;
  let useShared = P.cols <= 2048u;
  if (useShared) {
    for (var i4 = tid; i4 < P.cols / 4u; i4 += 256u) {
      let v = x[P.inOff4 + i4];
      shX[i4 * 4u] = v.x; shX[i4 * 4u + 1u] = v.y; shX[i4 * 4u + 2u] = v.z; shX[i4 * 4u + 3u] = v.w;
    }
    workgroupBarrier();
  }
  var acc = 0.0;
  if (row < P.rows) {
    for (var b = lane; b < P.blocksPerRow; b += 64u) {
      let bi = row * P.blocksPerRow + b;
      let scale = unpack2x16float(scales[bi >> 1u])[bi & 1u];
      let qBase = bi * 4u;
      var dot = 0.0;
      if (useShared) {
        let xBase = b * 32u;
        for (var j = 0u; j < 4u; j++) {
          let u = quants[qBase + j];
          for (var k = 0u; k < 8u; k++) {
            dot += i4f(u, k * 4u) * shX[xBase + j * 8u + k];
          }
        }
      } else {
        let xBase = P.inOff4 + b * 8u;
        for (var j = 0u; j < 4u; j++) {
          let u = quants[qBase + j];
          let xv0 = x[xBase + j * 2u];
          let xv1 = x[xBase + j * 2u + 1u];
          dot += i4f(u, 0u) * xv0.x + i4f(u, 4u) * xv0.y + i4f(u, 8u) * xv0.z + i4f(u, 12u) * xv0.w
               + i4f(u, 16u) * xv1.x + i4f(u, 20u) * xv1.y + i4f(u, 24u) * xv1.z + i4f(u, 28u) * xv1.w;
        }
      }
      acc += scale * dot;
    }
  }
  shMem[tid] = acc;
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (lane < stride) { shMem[tid] += shMem[tid + stride]; }
    workgroupBarrier();
  }
  if (lane == 0u && row < P.rows) {
    out[P.outOff + row] = shMem[tid];
  }
}`;
WGSL.embedQ4 = /* wgsl */`
struct Params { dim: u32, blocksPerRow: u32, row: u32, pad: u32 };
@group(0) @binding(0) var<storage, read> quants: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<u32>;
@group(0) @binding(2) var<storage, read_write> out: array<f32>;
@group(0) @binding(3) var<uniform> P: Params;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = gid.x;
  if (b >= P.blocksPerRow) { return; }
  let bi = P.row * P.blocksPerRow + b;
  let scale = unpack2x16float(scales[bi >> 1u])[bi & 1u];
  let qBase = bi * 4u;
  for (var j = 0u; j < 4u; j++) {
    let u = quants[qBase + j];
    for (var k = 0u; k < 8u; k++) {
      out[b * 32u + j * 8u + k] = (f32((u >> (k * 4u)) & 0xfu) - 8.0) * scale;
    }
  }
}`;

WGSL.add = /* wgsl */`
struct Params { n: u32, pad0: u32, pad1: u32, pad2: u32 };
@group(0) @binding(0) var<storage, read> src: array<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<f32>;
@group(0) @binding(2) var<uniform> P: Params;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  dst[i] += src[i];
}`;

class GpuEngine {
  constructor() { this.kind = 'webgpu'; this.pos = 0; this.memBytes = 0; }
  static async load(source, opts = {}) {
    const eng = new GpuEngine();
    await eng.init(source, opts);
    return eng;
  }
  makeBuffer(size, usage, label) {
    const buf = this.device.createBuffer({ size: Math.max(16, size), usage, label });
    this.memBytes += Math.max(16, size);
    return buf;
  }
  storageBuffer(bytes, label) {
    return this.makeBuffer(bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, label);
  }
  uploadBuffer(data /* ArrayBuffer|TypedArray */, usage, label) {
    const bytes = data.byteLength;
    const buf = this.device.createBuffer({ size: Math.max(16, bytes), usage, mappedAtCreation: true, label });
    new Uint8Array(buf.getMappedRange()).set(new Uint8Array(data.buffer || data, data.byteOffset || 0, bytes));
    buf.unmap();
    this.memBytes += Math.max(16, bytes);
    return buf;
  }
  uniform(values, floatIdx = []) {
    const buf = new ArrayBuffer(Math.max(16, values.length * 4));
    const dv = new DataView(buf);
    values.forEach((v, i) => {
      if (floatIdx.includes(i)) dv.setFloat32(i * 4, v, true);
      else dv.setUint32(i * 4, v >>> 0, true);
    });
    return this.uploadBuffer(buf, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, 'uniform');
  }
  bindGroup(pipeline, buffers) {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }
  async uploadQ8(source, header, t, onBytes) {
    const [rows, cols] = t.shape, blocksPerRow = cols / 32, rowBytes = blocksPerRow * 34;
    const chunks = [];
    const maxChunk = Math.min(this.bindingLimit, this.maxBufferSize || 256 * 1024 * 1024, this.chunkCap || 256 * 1024 * 1024);
    const rowsPerChunk = Math.max(2, Math.min(Math.floor(maxChunk / cols) & ~1, (this.maxWG || 65535) * 4 & ~1));
    for (let r0 = 0; r0 < rows; r0 += rowsPerChunk) {
      const r1 = Math.min(rows, r0 + rowsPerChunk), cr = r1 - r0;
      const rawBytes = cr * rowBytes;
      const raw = await source.slice(header.dataStart + t.offset + r0 * rowBytes,
                                     header.dataStart + t.offset + r1 * rowBytes);
      const padded = new Uint8Array(rawBytes + 8);
      padded.set(new Uint8Array(raw));
      const rawBuf = this.uploadBuffer(padded, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, t.name + ':raw');
      const quants = this.storageBuffer(this.quantMode === 'q4' ? cr * cols / 2 : cr * cols, t.name + ':q');
      const scales = this.storageBuffer(cr * blocksPerRow * 2, t.name + ':s');
      const totalPairs = cr * blocksPerRow / 2;
      const uni = this.uniform([blocksPerRow, cr, rowBytes, totalPairs]);
      const repackPipe = this.quantMode === 'q4' ? this.pipes.repackQ4 : this.pipes.repack;
      const bg = this.bindGroup(repackPipe, [rawBuf, quants, scales, uni]);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(repackPipe);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(totalPairs / 256));
      pass.end();
      this.device.queue.submit([enc.finish()]);
      await this.device.queue.onSubmittedWorkDone();
      rawBuf.destroy(); uni.destroy();
      this.memBytes -= (rawBytes + 8) + 16;
      chunks.push({ quants, scales, rowStart: r0, rows: cr, cols });
      if (onBytes) onBytes(rawBytes);
    }
    return { rows, cols, chunks };
  }
  async init(source, opts) {
    const gpu = (typeof navigator !== 'undefined' && navigator.gpu) || globalThis.__gpu;
    if (!gpu) throw new Error('WebGPU를 사용할 수 없습니다. Chrome/Edge 최신 버전 또는 WebGPU가 켜진 브라우저가 필요합니다.');
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('WebGPU 어댑터를 찾지 못했습니다 (GPU 접근이 차단됐을 수 있습니다).');
    this.adapterInfo = adapter.info || {};
    const lim = adapter.limits;
    this.bindingLimit = Math.min(lim.maxStorageBufferBindingSize || 128 * 1024 * 1024, 1024 * 1024 * 1024);
    this.maxBufferSize = Math.min(lim.maxBufferSize || 256 * 1024 * 1024, 2 * 1024 * 1024 * 1024);
    this.maxWG = lim.maxComputeWorkgroupsPerDimension || 65535;
    this.device = await adapter.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: this.bindingLimit,
        maxBufferSize: this.maxBufferSize,
        maxComputeWorkgroupsPerDimension: lim.maxComputeWorkgroupsPerDimension,
      },
    });
    if (opts.onDeviceLost) this.device.lost.then(info => opts.onDeviceLost(info));
    this.pipes = {};
    for (const [name, code] of Object.entries(WGSL)) {
      const module = this.device.createShaderModule({ code, label: name });
      if (module.getCompilationInfo) {
        const info = await module.getCompilationInfo();
        const errs = info.messages.filter(m => m.type === 'error');
        if (errs.length) throw new Error('셰이더 컴파일 오류 (' + name + '): ' + errs.map(m => m.message).join('; '));
      }
      this.pipes[name] = this.device.createComputePipeline({
        layout: 'auto', compute: { module, entryPoint: 'main' }, label: name,
      });
    }
    const header = await readHeader(source);
    const { cfg, meta, special } = cfgFromKV(header.kv);
    this.cfg = cfg; this.meta = meta; this.special = special;
    this.ctxLen = Math.min(opts.ctxLen || cfg.max_seq_len, cfg.max_seq_len);
    this.quantMode = opts.quantMode === 'q4' ? 'q4' : 'q8';
    this.chunkCap = opts.chunkCap || 0;
    const byName = validateTensors(header, cfg);
    this.tokenizer = new Tokenizer(header.kv['parallel_ssd.tokenizer_json'],
                                   header.kv['parallel_ssd.byte_vocab_hex'], special);
    const totalBytes = [...byName.values()].reduce((a, t) => a + t.byteSize, 0);
    let doneBytes = 0;
    const progress = n => { doneBytes += n; if (opts.onProgress) opts.onProgress(doneBytes / totalBytes); };
    this.weights = {}; this.f32 = {};
    for (const t of byName.values()) {
      if (t.type === TENSOR_TYPE.Q8_0) {
        this.weights[t.name] = await this.uploadQ8(source, header, t, progress);
      } else {
        const raw = await source.slice(header.dataStart + t.offset, header.dataStart + t.offset + t.byteSize);
        this.f32[t.name] = this.uploadBuffer(raw, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, t.name);
        progress(t.byteSize);
      }
    }
    this.buildGraph();
    this.reset();
  }
  buildGraph() {
    const cfg = this.cfg, D = cfg.dim;
    const sb = (n, label) => this.storageBuffer(n * 4, label);
    this.buf = {
      x: sb(D, 'x'), h: sb(D, 'h'), proj: sb(cfg.in_proj_dim, 'proj'),
      qOut: sb(cfg.q_dim, 'qOut'), merged: sb(cfg.q_dim + cfg.d_inner, 'merged'),
      convOut: sb(cfg.conv_dim, 'convOut'), ssmY: sb(cfg.d_inner, 'ssmY'),
      gate: sb(cfg.ffn_dim, 'gate'), up: sb(cfg.ffn_dim, 'up'), act: sb(cfg.ffn_dim, 'act'),
      resTmp: sb(D, 'resTmp'), logits: sb(cfg.vocab_size, 'logits'),
      scores: sb(cfg.n_heads * this.ctxLen, 'scores'), stats: sb(cfg.n_heads * 2, 'stats'),
      dummy: sb(4, 'dummy'),
    };
    let cacheSlotsTotal = 0;
    this.layerCache = [];
    for (let l = 0; l < cfg.n_layers; l++) {
      const cap = cfg.windows[l] > 0 ? cfg.windows[l] : this.ctxLen;
      this.layerCache.push({ cap, off: cacheSlotsTotal * cfg.kv_dim });
      cacheSlotsTotal += cap;
    }
    this.buf.kCache = sb(cacheSlotsTotal * cfg.kv_dim, 'kCache');
    this.buf.vCache = sb(cacheSlotsTotal * cfg.kv_dim, 'vCache');
    this.buf.ssmState = sb(cfg.n_layers * cfg.n_ssm_heads * cfg.ssm_head_dim * cfg.ssm_state, 'ssmState');
    this.buf.convHist = sb(cfg.n_layers * cfg.conv_kernel * cfg.conv_dim, 'convHist');
    this.dynUni = this.uniform([0, 0, 0, 0]);
    this.embedUni = this.uniform([D, D / 32, 0, 0]);
    this.staging = this.makeBuffer(cfg.vocab_size * 4,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, 'logitsStaging');
    const B = this.buf, P = this.pipes;
    const disp = (pipeline, buffers, wg) => ({ pipeline, bg: this.bindGroup(pipeline, buffers), wg });
    const matvecDisp = (wName, inBuf, inOff, outBuf, outOff) => {
      const w = this.weights[wName];
      return w.chunks.map(ch => {
        const uni = this.uniform([ch.rows, ch.cols / 32, inOff / 4, outOff + ch.rowStart, ch.cols, 0, 0, 0]);
        return disp(this.quantMode === 'q4' ? P.matvecQ4 : P.matvec, [ch.quants, ch.scales, inBuf, outBuf, uni], () => [Math.ceil(ch.rows / 4), 1, 1]);
      });
    };
    // embedding dispatches per chunk (chosen by token row at runtime)
    const emb = this.weights['token_embd.weight'];
    this.embedDisp = emb.chunks.map(ch => ({
      rowStart: ch.rowStart, rows: ch.rows,
      d: disp(this.quantMode === 'q4' ? P.embedQ4 : P.embed, [ch.quants, ch.scales, B.x, this.embedUni], () => [Math.ceil((D / 32) / 128) || 1, 1, 1]),
    }));
    this.logitsDisp = matvecDisp('token_embd.weight', B.h, 0, B.logits, 0);
    this.finalNormDisp = disp(P.rmsnorm,
      [B.x, this.f32['output_norm.weight'], B.h, this.uniform([D, 0, 0, 0])], () => [1, 1, 1]);
    const qOff = 0, kOff = cfg.q_dim, vOff = kOff + cfg.kv_dim, zOff = vOff + cfg.kv_dim;
    const xbcOff = zOff + cfg.d_inner, dtOff = xbcOff + cfg.conv_dim;
    const group = cfg.n_heads / cfg.n_kv_heads;
    this.layerDisp = [];
    for (let l = 0; l < cfg.n_layers; l++) {
      const f = n => this.f32[`blk.${l}.${n}`];
      const win = cfg.windows[l], cap = this.layerCache[l].cap, cacheOff = this.layerCache[l].off;
      const list = [];
      list.push(disp(P.rmsnorm, [B.x, f('norm_mixer'), B.h, this.uniform([D, 0, 0, 0])], () => [1, 1, 1]));
      list.push(...matvecDisp(`blk.${l}.W_in`, B.h, 0, B.proj, 0));
      list.push(disp(P.qkRopeKv,
        [B.proj, f('q_norm'), f('k_norm'), B.qOut, B.kCache, B.vCache,
         this.uniform([cfg.n_heads, cfg.n_kv_heads, cfg.head_dim, qOff, kOff, vOff,
                       cacheOff, cap, cfg.kv_dim, cfg.rope_theta, 0, 0], [9]), this.dynUni],
        () => [1, 1, 1]));
      list.push(disp(P.attnScores,
        [B.qOut, B.kCache, B.scores,
         this.uniform([cfg.head_dim, cfg.n_kv_heads, group, cfg.kv_dim, cacheOff, cap, win,
                       this.ctxLen, 1 / Math.sqrt(cfg.head_dim), 0, 0, 0], [8]), this.dynUni],
        pos => [cfg.n_heads, Math.ceil(Math.min(pos + 1, win > 0 ? win : this.ctxLen) / 128), 1]));
      list.push(disp(P.attnSoftmax,
        [B.scores, B.stats, this.uniform([win, this.ctxLen, 0, 0]), this.dynUni],
        () => [cfg.n_heads, 1, 1]));
      list.push(disp(P.attnAV,
        [B.scores, B.vCache, B.merged,
         this.uniform([cfg.head_dim, group, cfg.kv_dim, cacheOff, cap, win, this.ctxLen, 0]), this.dynUni],
        () => [cfg.n_heads, 1, 1]));
      list.push(disp(P.conv,
        [B.proj, f('conv_w'), f('conv_b'), B.convHist, B.convOut,
         this.uniform([cfg.conv_dim, xbcOff, l * cfg.conv_kernel * cfg.conv_dim, cfg.conv_kernel]), this.dynUni],
        () => [Math.ceil(cfg.conv_dim / 256), 1, 1]));
      list.push(disp(P.ssm,
        [B.convOut, B.proj, f('dt_bias'), f('A_log'), f('D_skip'), B.ssmState, B.ssmY,
         this.uniform([cfg.ssm_head_dim, cfg.ssm_state, cfg.ssm_groups, cfg.n_ssm_heads, cfg.d_inner,
                       l * cfg.n_ssm_heads * cfg.ssm_head_dim * cfg.ssm_state, dtOff, 0])],
        () => [cfg.n_ssm_heads, 1, 1]));
      list.push(disp(P.gatedNorm,
        [B.ssmY, B.proj, f('ssm_norm'), B.merged, this.uniform([cfg.d_inner, zOff, cfg.q_dim, 0])],
        () => [1, 1, 1]));
      list.push(...matvecDisp(`blk.${l}.W_out`, B.merged, 0, B.resTmp, 0));
      list.push(disp(P.add, [B.resTmp, B.x, this.uniform([D, 0, 0, 0])], () => [Math.ceil(D / 256), 1, 1]));
      list.push(disp(P.rmsnorm, [B.x, f('norm_ffn'), B.h, this.uniform([D, 0, 0, 0])], () => [1, 1, 1]));
      list.push(...matvecDisp(`blk.${l}.w_gate`, B.h, 0, B.gate, 0));
      list.push(...matvecDisp(`blk.${l}.w_up`, B.h, 0, B.up, 0));
      list.push(disp(P.siluMul, [B.gate, B.up, B.act, this.uniform([cfg.ffn_dim, 0, 0, 0])],
        () => [Math.ceil(cfg.ffn_dim / 256), 1, 1]));
      list.push(...matvecDisp(`blk.${l}.w_down`, B.act, 0, B.resTmp, 0));
      list.push(disp(P.add, [B.resTmp, B.x, this.uniform([D, 0, 0, 0])], () => [Math.ceil(D / 256), 1, 1]));
      this.layerDisp.push(list);
    }
  }
  reset() {
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.buf.ssmState);
    enc.clearBuffer(this.buf.convHist);
    this.device.queue.submit([enc.finish()]);
    this.pos = 0;
  }
  async forward(token, wantLogits) {
    if (this.pos >= this.ctxLen) throw new Error('컨텍스트 한계(' + this.ctxLen + ')에 도달했습니다');
    const pos = this.pos;
    const dyn = new Uint32Array([pos, 0, 0, 0]);
    this.device.queue.writeBuffer(this.dynUni, 0, dyn);
    const embChunk = this.embedDisp.find(c => token >= c.rowStart && token < c.rowStart + c.rows);
    const embUni = new Uint32Array([this.cfg.dim, this.cfg.dim / 32, token - embChunk.rowStart, 0]);
    this.device.queue.writeBuffer(this.embedUni, 0, embUni);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    const run = d => {
      pass.setPipeline(d.pipeline);
      pass.setBindGroup(0, d.bg);
      const [x, y, z] = d.wg(pos);
      pass.dispatchWorkgroups(x, y, z);
    };
    run(embChunk.d);
    for (const list of this.layerDisp) for (const d of list) run(d);
    if (wantLogits) {
      run(this.finalNormDisp);
      for (const d of this.logitsDisp) run(d);
    }
    pass.end();
    if (wantLogits) enc.copyBufferToBuffer(this.buf.logits, 0, this.staging, 0, this.cfg.vocab_size * 4);
    this.device.queue.submit([enc.finish()]);
    this.pos++;
    if (!wantLogits) return null;
    await this.staging.mapAsync(GPUMapMode.READ);
    const logits = new Float32Array(this.staging.getMappedRange().slice(0));
    this.staging.unmap();
    return logits;
  }
  async sync() { await this.device.queue.onSubmittedWorkDone(); }
  dispose() { try { this.device.destroy(); } catch (e) {} }
}

return {
  SPECIAL, DEFAULT_CFG, deriveCfg, parseGGUFHeader, cfgFromKV, validateTensors,
  blobSource, bytesSource, readHeader, repackQ8CPU, Tokenizer, sampleToken,
  mulberry32, CpuEngine, GpuEngine, f16ToF32,
};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HybridEngine;
