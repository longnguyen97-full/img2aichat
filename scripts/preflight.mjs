import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SKIP_ENGLISH = process.argv.includes('--skip-english');
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const VIETNAMESE_CHAR_RE = /[\u00C0-\u00D6\u00D8-\u024F\u1E00-\u1EFF]/;

const failures = [];

function fail(message) {
  failures.push(message);
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function assertExists(relPath, context) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing file "${relPath}" referenced by ${context}`);
    return false;
  }
  return true;
}

function checkManifest() {
  if (!assertExists('manifest.json', 'root')) return null;

  let manifest;
  try {
    manifest = JSON.parse(readText('manifest.json'));
  } catch (err) {
    fail(`Invalid manifest.json JSON: ${err.message}`);
    return null;
  }

  if (manifest.manifest_version !== 3) {
    fail(`manifest_version must be 3 (got ${manifest.manifest_version})`);
  }

  if (!manifest.name || typeof manifest.name !== 'string') {
    fail('manifest.name is required');
  }

  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) {
    fail(`manifest.version must follow x.y.z semver (got "${manifest.version}")`);
  }

  const desc = String(manifest.description || '');
  if (!desc.trim()) {
    fail('manifest.description must not be empty');
  } else if (desc.length > 132) {
    fail(`manifest.description exceeds 132 chars (${desc.length})`);
  }

  const commaCount = (desc.match(/,/g) || []).length;
  if (commaCount >= 3) {
    fail(
      `manifest.description has ${commaCount} commas — risk of Chrome Web Store "Yellow Argon" keyword-stuffing rejection`
    );
  }

  if (manifest.action?.default_popup) {
    assertExists(manifest.action.default_popup, 'action.default_popup');
  }

  if (manifest.background?.service_worker) {
    assertExists(manifest.background.service_worker, 'background.service_worker');
  }

  if (manifest.icons && typeof manifest.icons === 'object') {
    for (const [sizeStr, iconPath] of Object.entries(manifest.icons)) {
      if (!assertExists(iconPath, `icons.${sizeStr}`)) continue;
      const buf = fs.readFileSync(path.join(ROOT, iconPath));
      if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
        fail(`Icon "${iconPath}" is not a valid PNG`);
        continue;
      }
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      const expected = Number(sizeStr);
      if (width !== expected || height !== expected) {
        fail(`Icon "${iconPath}" dimensions ${width}x${height} do not match ${expected}x${expected}`);
      }
    }
  }

  if (Array.isArray(manifest.content_scripts)) {
    for (const cs of manifest.content_scripts) {
      for (const jsFile of cs.js || []) {
        assertExists(jsFile, 'content_scripts.js');
      }
    }
  }

  return manifest;
}

function collectFiles(dirRel, ext) {
  const fullDir = path.join(ROOT, dirRel);
  if (!fs.existsSync(fullDir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(rel, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(rel.replace(/\\/g, '/'));
    }
  }
  return results;
}

function checkJavaScriptSyntax() {
  const classicJsFiles = [
    ...collectFiles('popup', '.js'),
    ...collectFiles('content', '.js'),
  ];
  const moduleJsFiles = [
    ...collectFiles('background', '.js'),
    ...collectFiles('editor', '.js'),
    ...collectFiles('shared', '.js'),
  ];

  for (const rel of classicJsFiles) {
    try {
      execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], {
        stdio: 'pipe',
      });
    } catch (err) {
      fail(`Syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
    }
  }

  for (const rel of moduleJsFiles) {
    try {
      execFileSync(process.execPath, ['--input-type=module', '--check'], {
        input: readText(rel),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      fail(`ESM syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
    }
  }

  return [...classicJsFiles, ...moduleJsFiles];
}

function checkMv3Csp() {
  const htmlFiles = [
    ...collectFiles('popup', '.html'),
    ...collectFiles('editor', '.html'),
  ];

  const inlineScriptRe = /<script(?![^>]*\bsrc=)[^>]*>/i;
  const inlineHandlerRe = /\son[a-z]+\s*=\s*["']/i;

  for (const rel of htmlFiles) {
    const content = readText(rel);
    if (inlineScriptRe.test(content)) {
      fail(`MV3 CSP violation: inline <script> found in ${rel}`);
    }
    if (inlineHandlerRe.test(content)) {
      fail(`MV3 CSP violation: inline event handler found in ${rel}`);
    }
  }
}

function checkStorageQuotaSafety(manifest) {
  const hasUnlimited = Array.isArray(manifest?.permissions) && manifest.permissions.includes('unlimitedStorage');
  if (!hasUnlimited) return;

  for (const rel of collectFiles('background', '.js')) {
    const code = readText(rel);
    if (code.includes('storage.session')) {
      fail(
        `${rel} uses chrome.storage.session (10 MB cap) while unlimitedStorage is declared; use chrome.storage.local for image payloads`
      );
    }
  }
}

function checkEnglishOnly(jsFiles) {
  if (SKIP_ENGLISH) return;
  const runtimeFiles = [
    'manifest.json',
    ...collectFiles('popup', '.html'),
    ...collectFiles('editor', '.html'),
    ...jsFiles,
  ];

  for (const rel of runtimeFiles) {
    const lines = readText(rel).split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (VIETNAMESE_CHAR_RE.test(line)) {
        fail(`Non-English diacritic character in ${rel}:${idx + 1} -> ${line.trim()}`);
      }
    });
  }
}

const manifest = checkManifest();
const jsFiles = checkJavaScriptSyntax();
checkMv3Csp();
checkStorageQuotaSafety(manifest);
checkEnglishOnly(jsFiles);

if (failures.length > 0) {
  console.error('PREFLIGHT FAILED:');
  for (const item of failures) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
}

console.log(
  `PREFLIGHT OK: v${manifest.version}, ${jsFiles.length} JS files checked, desc ${manifest.description.length}/132 chars`
);
