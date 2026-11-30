// Minimal standalone QR Code (Byte mode, EC Level M, Versions 1..10) -> SVG string
// Zero external API calls; works offline on the course.
(function (global) {
  "use strict";

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // Version tables for EC Level M (00): [version, totalCodewords, ecPerBlock, [[numBlocks, dataPerBlock], ...], alignPositions]
  const VERSIONS_M = [
    [1, 26, 10, [[1, 16]], []],
    [2, 44, 16, [[1, 28]], [6, 18]],
    [3, 70, 26, [[1, 44]], [6, 22]],
    [4, 100, 18, [[2, 32]], [6, 26]],
    [5, 134, 24, [[2, 43]], [6, 30]],
    [6, 172, 16, [[4, 27]], [6, 34]],
    [7, 196, 18, [[4, 31]], [6, 22, 38]],
    [8, 242, 22, [[2, 38], [2, 39]], [6, 24, 42]],
    [9, 292, 22, [[3, 36], [2, 37]], [6, 26, 46]],
    [10, 346, 26, [[4, 43], [1, 44]], [6, 28, 50]]
  ];

  // Format info strings (15 bits, masked with 0x5412) for EC Level M (00) and masks 0..7
  const FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  // Version info (18 bits) for versions 7..10
  const VERSION_BITS = {
    7: 0x07c94,
    8: 0x085bc,
    9: 0x09a99,
    10: 0x0a4d3
  };

  function encodeQR(text) {
    const bytes = new TextEncoder().encode(String(text));
    let spec = null;
    for (const v of VERSIONS_M) {
      const cap = v[3].reduce((acc, [n, d]) => acc + n * d, 0);
      const overhead = v[0] <= 9 ? 2 : 3; // 4-bit mode + 8/16-bit len + 4-bit terminator
      if (bytes.length + overhead <= cap) {
        spec = v;
        break;
      }
    }
    if (!spec) throw new Error("QR payload too long");

    const [version, totalCw, ecPerBlock, groups, alignPos] = spec;
    const dataCap = groups.reduce((acc, [n, d]) => acc + n * d, 0);

    // Build bitstream: mode 0100 (byte), length (8 bits for v1..9, 16 bits for v10+)
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = dataCap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < maxBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }

    const dataCw = new Uint8Array(dataCap);
    for (let i = 0; i < dataCap; i++) {
      let val = 0;
      for (let j = 0; j < 8; j++) val = (val << 1) | bits[i * 8 + j];
      dataCw[i] = val;
    }

    // Split into blocks + compute RS EC
    const blocks = [];
    let offset = 0;
    for (const [count, dLen] of groups) {
      for (let i = 0; i < count; i++) {
        const slice = dataCw.subarray(offset, offset + dLen);
        offset += dLen;
        blocks.push({ data: slice, ec: rsRemainder(slice, ecPerBlock) });
      }
    }

    // Interleave
    const codewords = [];
    const maxDataLen = Math.max(...blocks.map((b) => b.data.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of blocks) if (i < b.data.length) codewords.push(b.data[i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const b of blocks) codewords.push(b.ec[i]);
    }

    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => new Int8Array(size)); // 0=empty, 1=dark, -1=light
    const reserved = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, dark) => {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      grid[r][c] = dark ? 1 : -1;
      reserved[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark =
            inBox &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(r, c, dark);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0);
      setMod(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    for (const r0 of alignPos) {
      for (const c0 of alignPos) {
        if (reserved[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setMod(r0 + dr, c0 + dc, dark);
          }
        }
      }
    }

    // Dark module & reserve format areas
    setMod(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        reserved[8][i] = 1;
        reserved[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      reserved[8][size - 1 - i] = 1;
      reserved[size - 1 - i][8] = 1;
    }

    // Version info for v >= 7
    if (VERSION_BITS[version] != null) {
      const vb = VERSION_BITS[version];
      for (let i = 0; i < 18; i++) {
        const bit = ((vb >>> i) & 1) === 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setMod(r, c, bit);
        setMod(c, r, bit);
      }
    }

    // Place data bits in zigzag
    const dataBits = [];
    for (const cw of codewords) {
      for (let i = 7; i >= 0; i--) dataBits.push((cw >>> i) & 1);
    }
    let bitIdx = 0;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const row = upward ? size - 1 - step : step;
        for (let d = 0; d < 2; d++) {
          const c = col - d;
          if (!reserved[row][c]) {
            const bit = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
            grid[row][c] = bit ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }

    // Apply best mask (evaluate masks 0..7)
    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    let bestMask = 0;
    let bestScore = Infinity;
    let bestGrid = null;

    for (let m = 0; m < 8; m++) {
      const candidate = grid.map((row, r) => {
        const copy = Int8Array.from(row);
        for (let c = 0; c < size; c++) {
          if (!reserved[r][c] && maskFn[m](r, c)) {
            copy[c] = copy[c] === 1 ? -1 : 1;
          }
        }
        return copy;
      });
      // Write format info
      const fb = FORMAT_BITS_M[m];
      for (let i = 0; i < 15; i++) {
        const dark = ((fb >>> i) & 1) === 1 ? 1 : -1;
        // First copy
        if (i < 6) candidate[i][8] = dark;
        else if (i < 8) candidate[i + 1][8] = dark;
        else candidate[size - 15 + i][8] = dark;
        // Second copy
        if (i < 8) candidate[8][size - 1 - i] = dark;
        else if (i < 9) candidate[8][15 - i] = dark;
        else candidate[8][14 - i] = dark;
      }

      // Simple penalty score (runs + 2x2 blocks)
      let pen = 0;
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (candidate[r][c] === candidate[r][c - 1]) {
            run++;
            if (run === 5) pen += 3;
            else if (run > 5) pen += 1;
          } else run = 1;
        }
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (candidate[r][c] === candidate[r - 1][c]) {
            run++;
            if (run === 5) pen += 3;
            else if (run > 5) pen += 1;
          } else run = 1;
        }
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = candidate[r][c];
          if (v === candidate[r][c + 1] && v === candidate[r + 1][c] && v === candidate[r + 1][c + 1]) {
            pen += 3;
          }
        }
      }
      if (pen < bestScore) {
        bestScore = pen;
        bestMask = m;
        bestGrid = candidate;
      }
    }

    return { size, grid: bestGrid, version, mask: bestMask };
  }

  function toSvg(text, px = 200) {
    const { size, grid } = encodeQR(text);
    const quiet = 4;
    const dim = size + quiet * 2;
    let paths = "";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] === 1) {
          paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths}" fill="#0c0c0c"/></svg>`;
  }

  global.OUQR = { encodeQR, toSvg };
})(typeof window !== "undefined" ? window : globalThis);
