(function () {
  "use strict";

  const L = [
    "0001101", "0011001", "0010011", "0111101", "0100011",
    "0110001", "0101111", "0111011", "0110111", "0001011"
  ];
  const G = [
    "0100111", "0110011", "0011011", "0100001", "0011101",
    "0111001", "0000101", "0010001", "0001001", "0010111"
  ];
  const R = [
    "1110010", "1100110", "1101100", "1000010", "1011100",
    "1001110", "1010000", "1000100", "1001000", "1110100"
  ];
  const PARITY = [
    "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
    "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"
  ];

  function patternRunWidths(pattern) {
    const widths = [];
    let current = pattern[0];
    let width = 1;
    for (let index = 1; index <= pattern.length; index += 1) {
      if (index < pattern.length && pattern[index] === current) {
        width += 1;
      } else {
        widths.push(width);
        current = pattern[index];
        width = 1;
      }
    }
    return widths;
  }

  const L_RUNS = L.map(patternRunWidths);
  const G_RUNS = G.map(patternRunWidths);
  const R_RUNS = R.map(patternRunWidths);

  function hamming(a, b) {
    let distance = 0;
    for (let index = 0; index < a.length; index += 1) {
      if (a[index] !== b[index]) distance += 1;
    }
    return distance;
  }

  function closestDigit(bits, patternSets) {
    let best = null;
    patternSets.forEach(({ type, patterns }) => {
      patterns.forEach((pattern, digit) => {
        const distance = hamming(bits, pattern);
        if (!best || distance < best.distance) best = { digit, type, distance };
      });
    });
    return best && best.distance <= 1 ? best : null;
  }

  function validEan13(value) {
    if (!/^\d{13}$/.test(value)) return false;
    let sum = 0;
    for (let index = 0; index < 12; index += 1) {
      sum += Number(value[index]) * (index % 2 === 0 ? 1 : 3);
    }
    return (10 - (sum % 10)) % 10 === Number(value[12]);
  }

  function validEan8(value) {
    if (!/^\d{8}$/.test(value)) return false;
    let sum = 0;
    for (let index = 0; index < 7; index += 1) {
      sum += Number(value[index]) * (index % 2 === 0 ? 3 : 1);
    }
    return (10 - (sum % 10)) % 10 === Number(value[7]);
  }

  function decodeEan13(bits) {
    if (bits.length !== 95 || hamming(bits.slice(0, 3), "101") ||
        hamming(bits.slice(45, 50), "01010") || hamming(bits.slice(92), "101")) return null;

    let leftDigits = "";
    let parity = "";
    let totalDistance = 0;
    for (let index = 0; index < 6; index += 1) {
      const chunk = bits.slice(3 + index * 7, 10 + index * 7);
      const match = closestDigit(chunk, [{ type: "L", patterns: L }, { type: "G", patterns: G }]);
      if (!match) return null;
      leftDigits += match.digit;
      parity += match.type;
      totalDistance += match.distance;
    }
    const firstDigit = PARITY.indexOf(parity);
    if (firstDigit < 0) return null;

    let rightDigits = "";
    for (let index = 0; index < 6; index += 1) {
      const chunk = bits.slice(50 + index * 7, 57 + index * 7);
      const match = closestDigit(chunk, [{ type: "R", patterns: R }]);
      if (!match) return null;
      rightDigits += match.digit;
      totalDistance += match.distance;
    }
    const value = `${firstDigit}${leftDigits}${rightDigits}`;
    return totalDistance <= 3 && validEan13(value) ? { rawValue: value, format: "ean_13" } : null;
  }

  function decodeEan8(bits) {
    if (bits.length !== 67 || hamming(bits.slice(0, 3), "101") ||
        hamming(bits.slice(31, 36), "01010") || hamming(bits.slice(64), "101")) return null;

    let value = "";
    let totalDistance = 0;
    for (let index = 0; index < 4; index += 1) {
      const chunk = bits.slice(3 + index * 7, 10 + index * 7);
      const match = closestDigit(chunk, [{ type: "L", patterns: L }]);
      if (!match) return null;
      value += match.digit;
      totalDistance += match.distance;
    }
    for (let index = 0; index < 4; index += 1) {
      const chunk = bits.slice(36 + index * 7, 43 + index * 7);
      const match = closestDigit(chunk, [{ type: "R", patterns: R }]);
      if (!match) return null;
      value += match.digit;
      totalDistance += match.distance;
    }
    return totalDistance <= 2 && validEan8(value) ? { rawValue: value, format: "ean_8" } : null;
  }

  function otsuThreshold(values) {
    const histogram = new Uint32Array(256);
    let sum = 0;
    for (const value of values) {
      const rounded = Math.max(0, Math.min(255, value | 0));
      histogram[rounded] += 1;
      sum += rounded;
    }
    let backgroundWeight = 0;
    let backgroundSum = 0;
    let maximumVariance = -1;
    let threshold = 128;
    for (let level = 0; level < 256; level += 1) {
      backgroundWeight += histogram[level];
      if (!backgroundWeight) continue;
      const foregroundWeight = values.length - backgroundWeight;
      if (!foregroundWeight) break;
      backgroundSum += level * histogram[level];
      const backgroundMean = backgroundSum / backgroundWeight;
      const foregroundMean = (sum - backgroundSum) / foregroundWeight;
      const variance = backgroundWeight * foregroundWeight * (backgroundMean - foregroundMean) ** 2;
      if (variance > maximumVariance) {
        maximumVariance = variance;
        threshold = level;
      }
    }
    return threshold;
  }

  function toRuns(binary) {
    const runs = [];
    let color = binary[0];
    let start = 0;
    for (let index = 1; index <= binary.length; index += 1) {
      if (index === binary.length || binary[index] !== color) {
        runs.push({ color, start, length: index - start, end: index });
        color = binary[index];
        start = index;
      }
    }
    return runs;
  }

  function similarGuard(a, b, c) {
    if (a.color !== 1 || b.color !== 0 || c.color !== 1) return false;
    const minimum = Math.min(a.length, b.length, c.length);
    const maximum = Math.max(a.length, b.length, c.length);
    return minimum >= 1 && maximum / minimum <= 2.2;
  }

  function sampleBits(binary, start, end, modules, offset) {
    const moduleWidth = (end - start) / modules;
    let result = "";
    for (let index = 0; index < modules; index += 1) {
      const position = Math.round(start + (index + 0.5 + offset) * moduleWidth);
      if (position < 0 || position >= binary.length) return null;
      result += binary[position] ? "1" : "0";
    }
    return result;
  }

  function closestRunDigit(observedRuns, patternSets) {
    const total = observedRuns.reduce((sum, run) => sum + run.length, 0);
    if (total < 5) return null;
    const moduleWidth = total / 7;
    let best = null;
    patternSets.forEach(({ type, patterns }) => {
      patterns.forEach((pattern, digit) => {
        let error = 0;
        let maximumError = 0;
        for (let index = 0; index < 4; index += 1) {
          const difference = Math.abs(observedRuns[index].length / moduleWidth - pattern[index]);
          error += difference;
          maximumError = Math.max(maximumError, difference);
        }
        if (!best || error < best.error) best = { digit, type, error, maximumError };
      });
    });
    return best && best.error <= 2.35 && best.maximumError <= 1.15 ? best : null;
  }

  function guardLooksValid(runs, index, expectedColor) {
    const guard = runs.slice(index, index + 3);
    if (guard.length !== 3 || guard[0].color !== expectedColor ||
        guard[1].color === expectedColor || guard[2].color !== expectedColor) return false;
    const minimum = Math.min(...guard.map((run) => run.length));
    const maximum = Math.max(...guard.map((run) => run.length));
    return minimum >= 1 && maximum / minimum <= 2.8;
  }

  function centerGuardLooksValid(runs, index) {
    const guard = runs.slice(index, index + 5);
    if (guard.length !== 5) return false;
    for (let offset = 0; offset < 5; offset += 1) {
      if (guard[offset].color !== (offset % 2 === 0 ? 0 : 1)) return false;
    }
    const minimum = Math.min(...guard.map((run) => run.length));
    const maximum = Math.max(...guard.map((run) => run.length));
    return minimum >= 1 && maximum / minimum <= 3;
  }

  function decodeRunLengthLine(binary) {
    const runs = toRuns(binary);
    for (let startIndex = 0; startIndex <= runs.length - 59; startIndex += 1) {
      if (!guardLooksValid(runs, startIndex, 1)) continue;
      const startModule = (runs[startIndex].length + runs[startIndex + 1].length + runs[startIndex + 2].length) / 3;
      const quiet = runs[startIndex - 1];
      if (quiet && (quiet.color !== 0 || quiet.length < startModule * 2)) continue;
      if (!centerGuardLooksValid(runs, startIndex + 27) || !guardLooksValid(runs, startIndex + 56, 1)) continue;
      const after = runs[startIndex + 59];
      const endModule = (runs[startIndex + 56].length + runs[startIndex + 57].length + runs[startIndex + 58].length) / 3;
      if (after && (after.color !== 0 || after.length < endModule * 2)) continue;

      let leftDigits = "";
      let parity = "";
      let totalError = 0;
      let failed = false;
      for (let digitIndex = 0; digitIndex < 6; digitIndex += 1) {
        const offset = startIndex + 3 + digitIndex * 4;
        const match = closestRunDigit(runs.slice(offset, offset + 4), [
          { type: "L", patterns: L_RUNS }, { type: "G", patterns: G_RUNS }
        ]);
        if (!match) { failed = true; break; }
        leftDigits += match.digit;
        parity += match.type;
        totalError += match.error;
      }
      if (failed) continue;
      const firstDigit = PARITY.indexOf(parity);
      if (firstDigit < 0) continue;

      let rightDigits = "";
      for (let digitIndex = 0; digitIndex < 6; digitIndex += 1) {
        const offset = startIndex + 32 + digitIndex * 4;
        const match = closestRunDigit(runs.slice(offset, offset + 4), [{ type: "R", patterns: R_RUNS }]);
        if (!match) { failed = true; break; }
        rightDigits += match.digit;
        totalError += match.error;
      }
      if (failed || totalError > 17) continue;
      const value = `${firstDigit}${leftDigits}${rightDigits}`;
      if (validEan13(value)) return { rawValue: value, format: "ean_13" };
    }
    return null;
  }

  function decodeBinaryLine(binary) {
    const runs = toRuns(binary);
    const starts = [];
    const ends = [];
    for (let index = 0; index <= runs.length - 3; index += 1) {
      const trio = runs.slice(index, index + 3);
      if (!similarGuard(...trio)) continue;
      const average = trio.reduce((sum, run) => sum + run.length, 0) / 3;
      const before = runs[index - 1];
      const after = runs[index + 3];
      if ((!before || before.color === 0 && before.length >= average * 2) && trio[0].start < binary.length * 0.55) {
        starts.push({ index, x: trio[0].start, average });
      }
      if ((!after || after.color === 0 && after.length >= average * 2) && trio[2].end > binary.length * 0.45) {
        ends.push({ index, x: trio[2].end, average });
      }
    }

    for (const modules of [95, 67]) {
      for (const start of starts) {
        for (const end of ends) {
          if (end.index <= start.index || end.x - start.x < modules) continue;
          const moduleWidth = (end.x - start.x) / modules;
          if (moduleWidth < 0.7) continue;
          const guardRatio = Math.max(start.average, end.average) / Math.min(start.average, end.average);
          if (guardRatio > 2.2 || start.average / moduleWidth < 0.45 || start.average / moduleWidth > 1.8) continue;
          for (const offset of [0, -0.18, 0.18, -0.3, 0.3]) {
            const bits = sampleBits(binary, start.x, end.x, modules, offset);
            if (!bits) continue;
            const decoded = modules === 95 ? decodeEan13(bits) : decodeEan8(bits);
            if (decoded) return decoded;
          }
        }
      }
    }
    return null;
  }

  function decodeGrayLine(gray) {
    const threshold = otsuThreshold(gray);
    for (const adjustment of [0, -12, 12, -24, 24]) {
      const binary = new Uint8Array(gray.length);
      const adjustedThreshold = Math.max(25, Math.min(230, threshold + adjustment));
      for (let index = 0; index < gray.length; index += 1) binary[index] = gray[index] < adjustedThreshold ? 1 : 0;
      const decoded = decodeRunLengthLine(binary) || decodeBinaryLine(binary);
      if (decoded) return decoded;
    }
    return null;
  }

  function readHorizontalLine(data, width, height, y, thickness = 3) {
    const result = new Uint8Array(width);
    const half = Math.floor(thickness / 2);
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      let count = 0;
      for (let dy = -half; dy <= half; dy += 1) {
        const sampleY = Math.max(0, Math.min(height - 1, y + dy));
        const offset = (sampleY * width + x) * 4;
        total += data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
        count += 1;
      }
      result[x] = total / count;
    }
    return result;
  }

  function readVerticalLine(data, width, height, x, thickness = 3) {
    const result = new Uint8Array(height);
    const half = Math.floor(thickness / 2);
    for (let y = 0; y < height; y += 1) {
      let total = 0;
      let count = 0;
      for (let dx = -half; dx <= half; dx += 1) {
        const sampleX = Math.max(0, Math.min(width - 1, x + dx));
        const offset = (y * width + sampleX) * 4;
        total += data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
        count += 1;
      }
      result[y] = total / count;
    }
    return result;
  }

  function decodeImageData(imageData) {
    const { data, width, height } = imageData;
    const positions = [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.26, 0.74];
    for (const position of positions) {
      const line = readHorizontalLine(data, width, height, Math.floor(height * position), 3);
      const result = decodeGrayLine(line);
      if (result) return result;
    }
    for (const position of positions.slice(0, 7)) {
      const line = readVerticalLine(data, width, height, Math.floor(width * position), 3);
      const result = decodeGrayLine(line);
      if (result) return result;
    }
    return null;
  }

  async function createNativeDetector() {
    if (!("BarcodeDetector" in window)) return null;
    try {
      const desired = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];
      const supported = BarcodeDetector.getSupportedFormats ? await BarcodeDetector.getSupportedFormats() : desired;
      const formats = desired.filter((format) => supported.includes(format));
      return new BarcodeDetector(formats.length ? { formats } : undefined);
    } catch (error) {
      return null;
    }
  }

  async function detect(source, detector) {
    if (detector) {
      try {
        const results = await detector.detect(source);
        const match = results.find((item) => item.rawValue && item.rawValue.trim());
        if (match) return { rawValue: match.rawValue.trim(), format: match.format || "unknown", source: "native" };
      } catch (error) {
        // Some browsers expose BarcodeDetector but reject video/canvas frames.
      }
    }
    try {
      const canvas = source instanceof HTMLCanvasElement ? source : null;
      if (!canvas) return null;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      const result = decodeImageData(imageData);
      return result ? { ...result, source: "local" } : null;
    } catch (error) {
      return null;
    }
  }

  window.LocalBarcodeScanner = { createNativeDetector, detect, decodeImageData };
}());
