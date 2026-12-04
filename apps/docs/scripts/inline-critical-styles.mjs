import {glob, readFile, writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {fileURLToPath} from 'node:url';
import {isMainThread, Worker, workerData} from 'node:worker_threads';
import Beasties from 'beasties';
import {basePath} from '../site-config.mjs';

const output = new URL('../out/', import.meta.url);
const outputDir = fileURLToPath(output);

async function processPages(pages, fallbackFace) {
  const optimizer = new Beasties({
    path: outputDir,
    publicPath: basePath + '/',
    preload: 'media',
    preloadFonts: false,
    inlineFonts: true,
    pruneSource: false,
    // These relational selectors reserve the header, sidebar and TOC grid tracks.
    allowRules: [/:has\(\.[^)]*--fd-/],
  });
  for (const page of pages) {
    const file = new URL(page, output);
    const html = await readFile(file, 'utf8');
    const optimized = await optimizer.process(html);
    // Preserve the original body, including MDX whitespace and React hydration data.
    const headEnd = optimized.indexOf('</head>');
    const head = optimized.slice(0, headEnd).replace('</style>', () => fallbackFace + '</style>');
    await writeFile(file, head + html.slice(html.indexOf('</head>')));
  }
}

if (isMainThread) {
  // Beasties keeps URL-backed fonts and drops local() faces. Keep the metric-matched
  // fallback in the critical stylesheet to preserve text metrics while Sans downloads.
  const fallbackFace = await readFile(new URL('../src/font-fallback.css', import.meta.url), 'utf8');
  const pages = [];
  for await (const page of glob(['index.html', 'docs/**/index.html'], {cwd: outputDir})) pages.push(page);
  const workers = Math.min(availableParallelism(), 8, pages.length);
  if (workers <= 1) {
    await processPages(pages, fallbackFace);
  } else {
    const buckets = Array.from({length: workers}, () => []);
    pages.forEach((page, index) => buckets[index % workers].push(page));
    await Promise.all(buckets.map(bucket => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {workerData: {pages: bucket, fallbackFace}});
      worker.once('error', reject);
      worker.once('exit', code => code === 0 ? resolve() : reject(new Error(`inline-critical-styles worker exited with code ${code}`)));
    })));
  }
} else {
  await processPages(workerData.pages, workerData.fallbackFace);
}
