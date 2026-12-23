/**
 * Extracts entries from "The_Oxford_3000_by_CEFR_level.pdf" into JSON
 * using only Node.js built-ins (fs, zlib).
 *
 * Handles:
 * - Multi-column layout (groups tokens by x-column and y-baseline)
 * - Exact ligature/superscript decoding via the PDF's own font encodings
 * - Wrapped lines (e.g., "light ... n.,\n adj." and superscript numbers)
 * - Homograph numbers (e.g., close1, close2) and sense notes (e.g., bank (money))
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const PDF_PATH = path.join(WORKSPACE, 'The_Oxford_3000_by_CEFR_level.pdf');
const OUT_PATH = path.join(WORKSPACE, 'oxford-3000-raw.json');

// Font-specific byte mappings taken directly from the PDF's ToUnicode CMap streams.
// /T1_2 is the bold headword font (Stream #10); /T1_3 is the italic POS font (Stream #11).
const HEADWORD_CMAP = {
  0x19: '2',
  0x1a: 'fl',
  0x1b: 'fi',
  0x1c: 'ffi',
  0x1d: 'ff',
  0x1e: '1',
  0x1f: ' ',
  0x92: '\u2019',
};

const POS_CMAP = {
  0x1f: 'fi',
};

const HEADER_CMAP = {
  0x1f: 'Th',
  0x99: '\u2122',
  0xa9: '\u00a9',
};

const DEFAULT_CMAP = {
  0x19: '2',
  0x1a: 'fl',
  0x1b: 'fi',
  0x1c: 'ffi',
  0x1d: 'ff',
  0x1e: '1',
  0x1f: 'fi',
  0x92: '\u2019',
  0x99: '\u2122',
  0xa9: '\u00a9',
};

function decodePdfBytes(raw, fontName) {
  const cmap =
    fontName === '/T1_2'
      ? HEADWORD_CMAP
      : fontName === '/T1_3'
        ? POS_CMAP
        : fontName === '/T1_1'
          ? HEADER_CMAP
          : DEFAULT_CMAP;

  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') { out += '\n'; i++; continue; }
      if (next === 'r') { out += '\r'; i++; continue; }
      if (next === 't') { out += '\t'; i++; continue; }
      if (next === 'b') { out += '\b'; i++; continue; }
      if (next === 'f') { out += '\f'; i++; continue; }
      if (next === '(' || next === ')' || next === '\\') { out += next; i++; continue; }
      if (/[0-7]/.test(next)) {
        let oct = next;
        if (i + 2 < raw.length && /[0-7]/.test(raw[i + 2])) oct += raw[i + 2];
        if (i + 3 < raw.length && /[0-7]/.test(raw[i + 3])) oct += raw[i + 3];
        const code = parseInt(oct, 8);
        i += oct.length;
        out += cmap[code] ?? String.fromCharCode(code);
        continue;
      }
      out += next;
      i++;
    } else {
      const code = raw.charCodeAt(i);
      out += cmap[code] ?? ch;
    }
  }
  return out;
}

function normalizeSpaces(s) {
  return s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractTextFromOperand(opText, fontName) {
  let out = '';
  // Parse (...) literal strings inside TJ array or Tj operand
  let i = 0;
  while (i < opText.length) {
    if (opText[i] === '(') {
      let depth = 1;
      let start = i + 1;
      i++;
      while (i < opText.length && depth > 0) {
        if (opText[i] === '\\') {
          i += 2;
          continue;
        }
        if (opText[i] === '(') depth++;
        else if (opText[i] === ')') depth--;
        i++;
      }
      const lit = opText.slice(start, i - 1);
      out += decodePdfBytes(lit, fontName);
    } else {
      i++;
    }
  }
  return out;
}

function extractPageStreams(pdfBuf) {
  const str = pdfBuf.toString('latin1');
  const pageStreams = [];
  let pos = 0;

  while (true) {
    const s = str.indexOf('stream', pos);
    if (s === -1) break;
    let dataStart = s + 6;
    if (str[dataStart] === '\r' && str[dataStart + 1] === '\n') dataStart += 2;
    else if (str[dataStart] === '\n') dataStart += 1;
    else { pos = s + 6; continue; }

    const e = str.indexOf('endstream', dataStart);
    if (e === -1) break;
    pos = e + 9;

    let dataEnd = e;
    while (dataEnd > dataStart && (str[dataEnd - 1] === '\n' || str[dataEnd - 1] === '\r')) {
      dataEnd--;
    }

    try {
      const dec = zlib.inflateSync(pdfBuf.subarray(dataStart, dataEnd)).toString('latin1');
      if (dec.includes('BT') && dec.includes('ET')) {
        // Detect page number from footer text like "1 / 12", "10 / 12", etc.
        const footerMatch = dec.match(/\[?\((?:1\)\d*\.?\d*\s*\()?(\d{1,2})\s*\/\s*1\)[\d.-]*\(2\)\]/);
        let pageNum = null;
        // Fallback: parse all text inside the first 500 chars of the stream
        const headText = dec.slice(0, 600);
        const tjMatches = headText.match(/\[[^\]]+\]TJ|\([^)]*\)Tj/g) || [];
        const joined = tjMatches.map((t) => extractTextFromOperand(t, '/T1_0')).join(' ');
        const pm = joined.match(/\b(\d{1,2})\s*\/\s*12\b/);
        if (pm) pageNum = Number(pm[1]);
        else if (footerMatch) pageNum = Number(footerMatch[1]);
        pageStreams.push({ pageNum, dec });
      }
    } catch {
      // Skip non-Flate or non-content streams
    }
  }

  pageStreams.sort((a, b) => (a.pageNum ?? 999) - (b.pageNum ?? 999));
  return pageStreams;
}

/**
 * Extracts positioned text spans from a single PDF content stream.
 */
function parseSpans(content) {
  const spans = [];
  let inText = false;
  let fontName = '';
  let fontSize = 9;
  let tm = [1, 0, 0, 1, 0, 0]; // [a, b, c, d, e(x), f(y)]
  let tlm = [1, 0, 0, 1, 0, 0]; // line matrix

  const tokenRe =
    /(\/[A-Za-z0-9_]+\s+[-+]?\d*\.?\d+\s+Tf|[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+Tm|[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+T[dD]|T\*|\[(?:[^\]\\]|\\.|\[[^\]]*\])*\]\s*TJ|\((?:[^)\\]|\\.)*\)\s*Tj|\bBT\b|\bET\b)/g;

  let m;
  while ((m = tokenRe.exec(content)) !== null) {
    const tok = m[0];
    if (tok === 'BT') {
      inText = true;
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
    } else if (tok === 'ET') {
      inText = false;
    } else if (!inText) {
      continue;
    } else if (tok.endsWith('Tf')) {
      const parts = tok.split(/\s+/);
      fontName = parts[0];
      fontSize = Math.abs(parseFloat(parts[1])) || 1;
    } else if (tok.endsWith('Tm')) {
      const nums = tok.slice(0, -2).trim().split(/\s+/).map(Number);
      tm = [...nums];
      tlm = [...nums];
    } else if (tok.endsWith('Td') || tok.endsWith('TD')) {
      const nums = tok.slice(0, -2).trim().split(/\s+/).map(Number);
      const tx = nums[0];
      const ty = nums[1];
      const newX = tlm[0] * tx + tlm[2] * ty + tlm[4];
      const newY = tlm[1] * tx + tlm[3] * ty + tlm[5];
      tlm = [tlm[0], tlm[1], tlm[2], tlm[3], newX, newY];
      tm = [...tlm];
    } else if (tok === 'T*') {
      // rare here
    } else if (tok.endsWith('TJ') || tok.endsWith('Tj')) {
      const text = extractTextFromOperand(tok, fontName);
      if (!text) continue;
      spans.push({
        text,
        x: tm[4],
        y: tm[5],
        scale: Math.abs(tm[3]) * fontSize,
        fontName,
      });
    }
  }

  return spans;
}

function isPosToken(str) {
  const s = normalizeSpaces(str);
  const posUnit =
    '(?:indefinite article|definite article|infinitive marker|modal v\\.|auxiliary v\\.|exclam\\.|number|adj\\.|adv\\.|prep\\.|conj\\.|pron\\.|det\\.|n\\.|v\\.)';
  return new RegExp(`^${posUnit}(?:\\s*[,/]\\s*${posUnit})*$`).test(s);
}

function parseEntryLine(rawLine, level, page) {
  const line = normalizeSpaces(rawLine);
  const posUnit =
    '(?:indefinite article|definite article|infinitive marker|modal v\\.|auxiliary v\\.|exclam\\.|number|adj\\.|adv\\.|prep\\.|conj\\.|pron\\.|det\\.|n\\.|v\\.)';
  const posRe = new RegExp(`\\s+(${posUnit}(?:\\s*[,/]\\s*${posUnit})*)$`);

  const m = line.match(posRe);
  if (!m) {
    return { error: 'NO_POS', raw: line, level, page };
  }

  const posRaw = m[1].trim();
  const headPart = line.slice(0, m.index).trim();

  // Extract optional clarification in parentheses, e.g. "(money)", "(from the sun/a lamp)"
  let senseNote = null;
  let headWithoutNote = headPart;
  const noteMatch = headPart.match(/\s*\(([^)]+)\)\s*$/);
  if (noteMatch) {
    senseNote = noteMatch[1].trim();
    headWithoutNote = headPart.slice(0, noteMatch.index).trim();
  }

  // Extract optional homograph number at the end of headWithoutNote, e.g. "close1", "second1"
  let homograph = null;
  let word = headWithoutNote;
  const homoMatch = headWithoutNote.match(/^([A-Za-z][A-Za-z\s'\u2019,-]*?)(\d+)$/);
  if (homoMatch) {
    word = homoMatch[1].trim();
    homograph = Number(homoMatch[2]);
  }

  const pos = posRaw
    .split(/\s*[,/]\s*/)
    .map((t) => t.trim().replace(/\.$/, ''))
    .filter(Boolean);

  return {
    word,
    level,
    pos,
    posRaw,
    ...(homograph !== null ? { homograph } : {}),
    ...(senseNote !== null ? { senseNote } : {}),
    raw: line,
    page,
  };
}

function main() {
  const pdfBuf = fs.readFileSync(PDF_PATH);
  const pages = extractPageStreams(pdfBuf);

  if (pages.length !== 12) {
    throw new Error(`Expected 12 pages, got ${pages.length}`);
  }

  const entries = [];
  const parseErrors = [];
  let currentLevel = null;

  for (const { pageNum, dec } of pages) {
    const spans = parseSpans(dec);

    // Filter out footer and title banner (bottom y < 50, page 1 top title y > 730)
    const bodySpans = spans.filter((sp) => {
      const s = normalizeSpaces(sp.text);
      if (!s) return false;
      if (sp.y < 50) return false;
      if (pageNum === 1 && sp.y > 700 && sp.scale > 10) return false;
      if (pageNum === 1 && /most important words/i.test(s)) return false;
      return true;
    });

    // Cluster into 4 columns based on x coordinate (A4 width ~595pt, margins ~42pt)
    const colStarts = [42, 174, 306, 438];
    const cols = [[], [], [], []];
    for (const sp of bodySpans) {
      let colIdx = 0;
      for (let c = 1; c < 4; c++) {
        if (sp.x >= colStarts[c] - 12) colIdx = c;
      }
      cols[colIdx].push(sp);
    }

    for (let c = 0; c < 4; c++) {
      const colSpans = cols[c];
      if (colSpans.length === 0) continue;

      // Sort by descending y (top to bottom), ascending x (left to right)
      colSpans.sort((a, b) => b.y - a.y || a.x - b.x);

      // Group spans into visual lines, keeping superscripts attached to their base line
      const lines = [];
      for (const sp of colSpans) {
        let matched = null;
        for (const ln of lines) {
          if (Math.abs(ln.y - sp.y) <= 2.8) {
            matched = ln;
            break;
          }
          // Superscript digit (smaller scale, shifted up by 1..5pt)
          if (sp.scale < 8 && /^\d+$/.test(sp.text.trim()) && sp.y - ln.y > 0 && sp.y - ln.y <= 5.5) {
            matched = ln;
            break;
          }
        }
        if (matched) {
          matched.spans.push(sp);
        } else {
          lines.push({ y: sp.y, spans: [sp] });
        }
      }

      // If a superscript was placed on its own line just above its base line, merge it down
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const joined = normalizeSpaces(ln.spans.map((s) => s.text).join(''));
        if (/^[1-9]$/.test(joined) && i + 1 < lines.length && ln.y - lines[i + 1].y <= 6) {
          lines[i + 1].spans.push(...ln.spans);
          lines[i] = null;
        }
      }

      const textLines = lines
        .filter(Boolean)
        .sort((a, b) => b.y - a.y)
        .map((ln) => {
          ln.spans.sort((a, b) => a.x - b.x);
          let out = '';
          let prev = null;
          for (const sp of ln.spans) {
            const part = sp.text;
            if (prev) {
              const prevEndsSpace = /\s$/.test(out);
              const nextStartsSpace = /^\s/.test(part);
              const isSuperscriptDigit = sp.scale < 8 && /^\d+$/.test(part.trim());
              const fontChanged = sp.fontName !== prev.fontName;
              const prevWasSuperscript = prev.scale < 8 && /^\d+$/.test(prev.text.trim());
              if (
                !prevEndsSpace &&
                !nextStartsSpace &&
                !isSuperscriptDigit &&
                (prevWasSuperscript || (fontChanged && (part.startsWith('(') || /^[a-z]/.test(part))))
              ) {
                out += ' ';
              }
            }
            out += part;
            prev = sp;
          }
          // Fix page-1 shifted font alias where headword NBSP (0x1f) decoded as 'fi' and POS 'fi' (0x1f) decoded as ' '
          out = out.replace(/^a,fian\b/, 'a, an').replace(/\binde nite\b/, 'indefinite');
          return normalizeSpaces(out);
        })
        .filter(Boolean);

      // Rejoin wrapped entries (e.g., "light ... n.," followed by "adj.")
      const logicalLines = [];
      for (const tl of textLines) {
        if (/^(A1|A2|B1|B2)$/.test(tl)) {
          logicalLines.push(tl);
          continue;
        }
        if (logicalLines.length > 0) {
          const prev = logicalLines[logicalLines.length - 1];
          const prevIsLevel = /^(A1|A2|B1|B2)$/.test(prev);
          if (!prevIsLevel && (/[,/]$/.test(prev) || isPosToken(tl))) {
            logicalLines[logicalLines.length - 1] = `${prev} ${tl}`;
            continue;
          }
        }
        logicalLines.push(tl);
      }

      for (const ll of logicalLines) {
        if (/^(A1|A2|B1|B2)$/.test(ll)) {
          currentLevel = ll;
          continue;
        }
        if (!currentLevel) continue;
        // Guard against stray page header/subtitle lines
        if (/Oxford 3000/i.test(ll)) continue;

        const parsed = parseEntryLine(ll, currentLevel, pageNum);
        if (parsed.error) {
          parseErrors.push(parsed);
        } else {
          entries.push(parsed);
        }
      }
    }
  }

  const countsByLevel = { A1: 0, A2: 0, B1: 0, B2: 0 };
  for (const e of entries) {
    countsByLevel[e.level] = (countsByLevel[e.level] || 0) + 1;
  }

  const output = {
    source: path.basename(PDF_PATH),
    extractedAt: new Date().toISOString(),
    totalEntries: entries.length,
    countsByLevel,
    entries,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2), 'utf8');

  console.log('Saved:', OUT_PATH);
  console.log('Total entries:', entries.length);
  console.log('Counts by level:', countsByLevel);
  console.log('Parse errors:', parseErrors.length);
  if (parseErrors.length > 0) {
    console.log('Errors:', JSON.stringify(parseErrors, null, 2));
  }
}

main();
