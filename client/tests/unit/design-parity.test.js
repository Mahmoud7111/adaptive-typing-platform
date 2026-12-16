/**
 * FE-26 automated DESIGN.md token, typography, motion, layout, semantic-token hygiene,
 * and single-stylesheet parity checks (SYS-53–56, DESIGN.md sections 1–12).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
const clientSrcDir = join(rootDir, 'client', 'src');
const designDoc = readFileSync(join(rootDir, 'DESIGN.md'), 'utf8');
const indexCss = readFileSync(join(clientSrcDir, 'index.css'), 'utf8');
const mainJsx = readFileSync(join(clientSrcDir, 'main.jsx'), 'utf8');
const indexHtml = readFileSync(join(rootDir, 'client', 'index.html'), 'utf8');
const landingJsx = readFileSync(
  join(clientSrcDir, 'features', 'auth', 'LandingPage.jsx'),
  'utf8',
);

/**
 * Recursively collect file paths under a directory matching an extension predicate.
 *
 * @param {string} directory Root directory to walk.
 * @param {(filePath: string) => boolean} predicate Filter callback for files.
 * @returns {Array<string>} Matched absolute file paths.
 */
function collectFiles(directory, predicate) {
  const results = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = join(directory, entry);
    const info = statSync(fullPath);
    if (info.isDirectory()) {
      results.push(...collectFiles(fullPath, predicate));
    } else if (predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

test('FE-26 all 34 DESIGN.md semantic colour variables match Light and Dark tokens in index.css', () => {
  const rows = [
    ...designDoc.matchAll(
      /^\| `color\/([a-z/]+)` \| `(#[0-9A-Fa-f]{6})` \| `(#[0-9A-Fa-f]{6})` \|/gm,
    ),
  ];
  assert.equal(rows.length, 34);

  const lightBlock = indexCss.match(
    /:root,\s*\[data-theme="light"\] \{([\s\S]*?)\n\}/,
  )?.[1];
  const darkBlock = indexCss.match(
    /\[data-theme="dark"\] \{([\s\S]*?)\n\}/,
  )?.[1];
  assert.ok(lightBlock && darkBlock);

  const readToken = (block, name) =>
    block
      .match(new RegExp(`--tf-color-${name}:\\s*(#[0-9A-Fa-f]{6})`))?.[1]
      ?.toUpperCase();

  for (const [, name, expectedLight, expectedDark] of rows) {
    const cssName = name.replace(/\//g, '-');
    assert.equal(
      readToken(lightBlock, cssName),
      expectedLight.toUpperCase(),
      `Light token mismatch for color/${name}`,
    );
    assert.equal(
      readToken(darkBlock, cssName),
      expectedDark.toUpperCase(),
      `Dark token mismatch for color/${name}`,
    );
  }
});

test('FE-26 all 11 DESIGN.md product colour pairs are mapped in Light, Dark, and @theme inline', () => {
  const productPairs = [
    ['keyboard-case', '#E1E9F6', '#2B3749'],
    ['selected-key-evidence', '#DCE8FF', '#1E3551'],
    ['map-sand', '#F9EFDA', '#302D29'],
    ['terrace-sage', '#D5E9D6', '#283D34'],
    ['terrace-blue', '#D6E5F7', '#293C52'],
    ['terrace-apricot', '#F3C9A4', '#48372E'],
    ['worked-paper', '#FFF6E9', '#292C31'],
    ['suggested-drill', '#D9EDDF', '#203A31'],
    ['streak-panel', '#F9E7D5', '#403129'],
    ['chart-speed', '#245BC4', '#93B5FF'],
    ['chart-accuracy', '#24714F', '#84CDA8'],
  ];

  const lightBlock = indexCss.match(
    /:root,\s*\[data-theme="light"\] \{([\s\S]*?)\n\}/,
  )[1];
  const darkBlock = indexCss.match(
    /\[data-theme="dark"\] \{([\s\S]*?)\n\}/,
  )[1];
  const themeBlock = indexCss.match(/@theme inline \{([\s\S]*?)\n\}/)[1];

  for (const [token, lightHex, darkHex] of productPairs) {
    assert.match(
      lightBlock,
      new RegExp(`--tf-color-${token}:\\s*${lightHex}`, 'i'),
      `Missing light product token --tf-color-${token}`,
    );
    assert.match(
      darkBlock,
      new RegExp(`--tf-color-${token}:\\s*${darkHex}`, 'i'),
      `Missing dark product token --tf-color-${token}`,
    );
    assert.match(
      themeBlock,
      new RegExp(`--color-${token}:\\s*var\\(--tf-color-${token}\\)`),
      `Missing @theme inline mapping for --color-${token}`,
    );
  }
});

test('FE-26 typography, layout, radius, motion, focus, forced-colours, and single-stylesheet invariants hold', () => {
  // Single styling entry point in main.jsx and across client/src
  const cssImports = [...mainJsx.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(cssImports, ['./index.css']);

  const cssFiles = collectFiles(clientSrcDir, (filePath) =>
    filePath.endsWith('.css'),
  ).map((filePath) => relative(clientSrcDir, filePath).replace(/\\/g, '/'));
  assert.deepEqual(cssFiles, ['index.css']);

  // Approved font families loaded in index.html
  for (const font of [
    'Open+Sans',
    'IBM+Plex+Mono',
    'Noto+Sans+Arabic',
    'Source+Serif+4',
  ]) {
    assert.ok(
      indexHtml.includes(font),
      `Expected ${font} in client/index.html`,
    );
  }

  // Layout, radius, motion, 3px focus ring, reduced-motion, and forced-colour rules
  const expectedRules = [
    /--header-height:\s*72px/,
    /--sidebar-width:\s*224px/,
    /--content-max:\s*1200px/,
    /--study-max:\s*960px/,
    /--radius-control:\s*12px/,
    /--radius-card:\s*20px/,
    /--radius-dialog:\s*24px/,
    /--motion-duration-fast:\s*120ms/,
    /--motion-duration-standard:\s*180ms/,
    /--motion-duration-panel:\s*240ms/,
    /cubic-bezier\(0\.23, 1, 0\.32, 1\)/,
    /cubic-bezier\(0\.77, 0, 0\.175, 1\)/,
    /cubic-bezier\(0\.32, 0\.72, 0, 1\)/,
    /outline:\s*3px solid var\(--tf-color-focus-ring\)/,
    /outline-offset:\s*2px/,
    /@media \(prefers-reduced-motion: reduce\)/,
    /@media \(forced-colors: active\)/,
    /--color-action-focus:\s*var\(--tf-color-focus-ring\)/,
  ];
  for (const pattern of expectedRules) {
    assert.match(indexCss, pattern, `Expected CSS token/rule ${pattern}`);
  }
});

test('FE-26 landing page preserves DESIGN.md section 9.3 frame order without invented proof', () => {
  const orderedMarkers = [
    'className="landing-hero',
    'id="how-it-works"',
    'className="landing-dashboard-preview"',
    'id="touch-statement-title"',
    'id="course-preview"',
    'className="landing-focus-section"',
    'id="questions"',
    'className="landing-closing"',
    '<footer className="landing-footer">',
  ];

  let previousIndex = -1;
  for (const marker of orderedMarkers) {
    const index = landingJsx.indexOf(marker);
    assert.ok(
      index > previousIndex,
      `Landing section out of order or missing: ${marker}`,
    );
    previousIndex = index;
  }

  // No unsubstantiated testimonials or efficacy guarantees (DESIGN.md 1.2 & 9.3)
  assert.doesNotMatch(landingJsx, /testimonial|trustpilot|5-star|guaranteed wpm/i);
});

test('FE-26 JSX components avoid hardcoded focus shadows, raw purple classes, and media-only dark: variants', () => {
  const jsxFiles = collectFiles(clientSrcDir, (filePath) =>
    filePath.endsWith('.jsx'),
  );
  assert.ok(jsxFiles.length > 20);

  for (const filePath of jsxFiles) {
    const relPath = relative(rootDir, filePath).replace(/\\/g, '/');
    const source = readFileSync(filePath, 'utf8');

    assert.doesNotMatch(
      source,
      /rgba\(6,\s*_?102,\s*_?223/,
      `Hardcoded legacy focus ring rgba found in ${relPath}`,
    );
    assert.doesNotMatch(
      source,
      /\bdark:[a-z]/,
      `Media-only dark: utility breaks [data-theme="dark"] parity in ${relPath}`,
    );
    assert.doesNotMatch(
      source,
      /\b(?:bg|text|border)-purple-/,
      `Non-semantic purple-* utility found in ${relPath}`,
    );
  }
});
