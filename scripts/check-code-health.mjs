import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const files = walkFiles(SRC_DIR);
const nonTestContents = new Map();
for (const f of files) {
  if (!f.endsWith('.test.ts') && !f.endsWith('.test.tsx')) {
    nonTestContents.set(f, fs.readFileSync(f, 'utf8'));
  }
}

const errors = [];

// 1. Check for orphaned components/views (no imports anywhere in src/)
for (const [file] of nonTestContents) {
  const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
  if (!rel.startsWith('components/') && !rel.startsWith('views/')) continue;
  const base = path.basename(file, path.extname(file));
  let referenced = false;
  for (const [otherFile, content] of nonTestContents) {
    if (otherFile === file) continue;
    if (
      content.includes(`/${base}'`) ||
      content.includes(`/${base}"`) ||
      content.includes(`'${base}'`) ||
      content.includes(`"${base}"`)
    ) {
      referenced = true;
      break;
    }
  }
  if (!referenced) {
    errors.push(`Orphaned UI file with zero references: src/${rel}`);
  }
}

// 2. Prevent reintroducing hardcoded Google Workspace domain locks or console.log
for (const [file, content] of nonTestContents) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (/hd\s*:\s*['"]gocathedral\.com['"]/.test(content)) {
    errors.push(`Disallowed hardcoded OAuth hd lock in ${rel}`);
  }
  if (/\bconsole\.log\s*\(/.test(content)) {
    errors.push(`Stray console.log found in ${rel}`);
  }
}

if (errors.length > 0) {
  console.error('Code health check failed:\n' + errors.map((e) => ` - ${e}`).join('\n'));
  process.exit(1);
}

console.log(`Code health check passed (${nonTestContents.size} source files inspected).`);
