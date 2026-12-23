const { normalizePackageName } = require('./dependency-analyzer.js');

/**
 * Curated database of heavy or legacy packages and lighter/native alternatives.
 * Sizes are in bytes (approximate minified / gzipped baselines for comparison).
 */
const PACKAGE_ALTERNATIVES = {
  'moment': {
    alternative: 'dayjs',
    alternativeLabel: 'Day.js (or date-fns)',
    estimatedBeforeSize: 290000,
    estimatedBeforeGzip: 72000,
    estimatedAfterSize: 6500,
    estimatedAfterGzip: 2900,
    whyItMatters:
      'Moment.js is a large legacy library (~290 KB minified) that bundles all locales by default and is not tree-shakeable.',
    solution:
      "Replace 'moment' with 'dayjs' (nearly identical API, ~2.9 KB gzipped) or 'date-fns' for tree-shakeable date utilities.",
    exampleBefore:
      "import moment from 'moment';\nmoment().format('YYYY-MM-DD');",
    exampleAfter: "import dayjs from 'dayjs';\ndayjs().format('YYYY-MM-DD');",
    quickFixAvailable: false,
  },
  'moment-timezone': {
    alternative: 'Intl.DateTimeFormat / dayjs',
    alternativeLabel: 'Intl.DateTimeFormat or dayjs timezone',
    estimatedBeforeSize: 950000,
    estimatedBeforeGzip: 190000,
    estimatedAfterSize: 8500,
    estimatedAfterGzip: 3500,
    whyItMatters:
      'moment-timezone bundles massive IANA timezone data tables (~950 KB minified) into your application.',
    solution:
      'Use native `Intl.DateTimeFormat` with `timeZone` (0 KB) or `dayjs` with its lightweight `timezone` plugin.',
    exampleBefore:
      "import moment from 'moment-timezone';\nmoment.tz('2026-01-01', 'America/New_York');",
    exampleAfter:
      "new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York' }).format(new Date());",
    quickFixAvailable: false,
  },
  'lodash': {
    alternative: 'lodash/<fn> or lodash-es',
    alternativeLabel: 'Cherry-picked lodash/<fn> or lodash-es',
    estimatedBeforeSize: 72000,
    estimatedBeforeGzip: 25000,
    estimatedAfterSize: 4000,
    estimatedAfterGzip: 1500,
    whyItMatters:
      "Importing from the main 'lodash' CommonJS entry point often pulls in the entire utility library (~70 KB minified) when bundlers cannot tree-shake it.",
    solution:
      "Use cherry-picked imports like `import debounce from 'lodash/debounce'`, or switch to 'lodash-es' / native ES6+ methods.",
    exampleBefore: "import { debounce } from 'lodash';",
    exampleAfter: "import debounce from 'lodash/debounce';",
    quickFixAvailable: true,
    fixType: 'cherry-pick-lodash',
  },
  'underscore': {
    alternative: 'Native ES6+ / lodash-es',
    alternativeLabel: 'Native ES6+ methods',
    estimatedBeforeSize: 20000,
    estimatedBeforeGzip: 7000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Most Underscore utilities (map, filter, find, uniq, assign) are now built into standard JavaScript.',
    solution:
      'Replace Underscore helpers with native Array/Object/Set methods (0 KB).',
    exampleBefore: "import _ from 'underscore';\n_.uniq(items);",
    exampleAfter: '[...new Set(items)];',
    quickFixAvailable: false,
  },
  'ramda': {
    alternative: 'remeda / Native ES6+',
    alternativeLabel: 'Native ES6+ or remeda',
    estimatedBeforeSize: 55000,
    estimatedBeforeGzip: 16000,
    estimatedAfterSize: 3000,
    estimatedAfterGzip: 1200,
    whyItMatters:
      'Importing Ramda adds significant bundle overhead when standard array/object helpers or tree-shakeable `remeda` suffice.',
    solution:
      'Use native Array/Object methods or switch to `remeda` for TypeScript-first, tree-shakeable utilities.',
    exampleBefore: "import R from 'ramda';\nR.uniq(items);",
    exampleAfter: '[...new Set(items)];',
    quickFixAvailable: false,
  },
  'axios': {
    alternative: 'fetch / ky',
    alternativeLabel: 'Native fetch() or ky',
    estimatedBeforeSize: 32000,
    estimatedBeforeGzip: 12000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Axios adds ~12 KB gzipped to your bundle for HTTP requests that modern browsers and Node.js 18+ support natively via fetch().',
    solution:
      'Use the built-in `fetch()` API (0 KB bundle cost), or `ky` (~3 KB gzipped) if you need retries and JSON helpers.',
    exampleBefore:
      "import axios from 'axios';\nconst { data } = await axios.get('/api/items');",
    exampleAfter:
      "const res = await fetch('/api/items');\nconst data = await res.json();",
    quickFixAvailable: false,
  },
  'node-fetch': {
    alternative: 'Native fetch()',
    alternativeLabel: 'Built-in fetch() (Node 18+)',
    estimatedBeforeSize: 25000,
    estimatedBeforeGzip: 9000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Node.js 18+ includes global `fetch()` natively, making `node-fetch` unnecessary.',
    solution: 'Remove `node-fetch` and use the global `fetch()` API.',
    exampleBefore: "import fetch from 'node-fetch';",
    exampleAfter: '// Use global fetch() directly',
    quickFixAvailable: false,
  },
  'isomorphic-fetch': {
    alternative: 'Native fetch()',
    alternativeLabel: 'Built-in fetch()',
    estimatedBeforeSize: 18000,
    estimatedBeforeGzip: 6500,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Modern browsers and Node.js 18+ both ship native `fetch()`, eliminating the need for universal fetch wrappers.',
    solution: 'Use the standard global `fetch()` API directly.',
    exampleBefore: "import fetch from 'isomorphic-fetch';",
    exampleAfter: '// Use global fetch() directly',
    quickFixAvailable: false,
  },
  'cross-fetch': {
    alternative: 'Native fetch()',
    alternativeLabel: 'Built-in fetch()',
    estimatedBeforeSize: 18000,
    estimatedBeforeGzip: 6500,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Modern browsers and Node.js 18+ include native `fetch()`, making `cross-fetch` redundant.',
    solution: 'Use global `fetch()` directly.',
    exampleBefore: "import fetch from 'cross-fetch';",
    exampleAfter: '// Use global fetch() directly',
    quickFixAvailable: false,
  },
  'request': {
    alternative: 'Native fetch() / undici',
    alternativeLabel: 'Native fetch() or undici',
    estimatedBeforeSize: 180000,
    estimatedBeforeGzip: 52000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'The `request` package is officially deprecated and pulls in dozens of heavy transitive dependencies.',
    solution: 'Migrate to native `fetch()` (0 KB) or `undici` for Node.js.',
    exampleBefore: "const request = require('request');",
    exampleAfter: "const res = await fetch('https://example.com');",
    quickFixAvailable: false,
  },
  'superagent': {
    alternative: 'Native fetch() / ky',
    alternativeLabel: 'Native fetch() or ky',
    estimatedBeforeSize: 45000,
    estimatedBeforeGzip: 15000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Superagent adds ~15 KB gzipped for HTTP requests that native `fetch()` handles natively.',
    solution: 'Use `fetch()` (0 KB) or `ky` (~3 KB gzipped).',
    exampleBefore: "import superagent from 'superagent';",
    exampleAfter: "const data = await fetch('/api').then(r => r.json());",
    quickFixAvailable: false,
  },
  'jquery': {
    alternative: 'Native DOM APIs',
    alternativeLabel: 'Native DOM APIs (querySelector / fetch)',
    estimatedBeforeSize: 88000,
    estimatedBeforeGzip: 30000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'jQuery adds ~30 KB gzipped for DOM manipulation and AJAX features that are now standard in all modern browsers.',
    solution:
      'Use `document.querySelector()`, `classList`, `addEventListener()`, and `fetch()` directly.',
    exampleBefore: "import $ from 'jquery';\n$('.btn').on('click', handler);",
    exampleAfter:
      "document.querySelectorAll('.btn').forEach(el => el.addEventListener('click', handler));",
    quickFixAvailable: false,
  },
  'classnames': {
    alternative: 'clsx',
    alternativeLabel: 'clsx',
    estimatedBeforeSize: 1500,
    estimatedBeforeGzip: 750,
    estimatedAfterSize: 500,
    estimatedAfterGzip: 300,
    whyItMatters:
      '`clsx` is a drop-in replacement for `classnames` that is smaller and faster.',
    solution: "Replace 'classnames' with 'clsx'.",
    exampleBefore: "import classNames from 'classnames';",
    exampleAfter: "import clsx from 'clsx';",
    quickFixAvailable: false,
  },
  'uuid': {
    alternative: 'crypto.randomUUID()',
    alternativeLabel: 'Native crypto.randomUUID()',
    estimatedBeforeSize: 11000,
    estimatedBeforeGzip: 4200,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Modern browsers and Node.js (v14.17+) provide `crypto.randomUUID()` natively with zero bundle overhead.',
    solution: 'Replace `uuidv4()` with `crypto.randomUUID()`.',
    exampleBefore: "import { v4 as uuidv4 } from 'uuid';\nconst id = uuidv4();",
    exampleAfter: 'const id = crypto.randomUUID();',
    quickFixAvailable: false,
  },
  'shortid': {
    alternative: 'crypto.randomUUID() / nanoid',
    alternativeLabel: 'crypto.randomUUID() or nanoid',
    estimatedBeforeSize: 16000,
    estimatedBeforeGzip: 5500,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`shortid` is deprecated due to collision risks and adds unnecessary bundle weight.',
    solution: 'Use `crypto.randomUUID()` (0 KB) or `nanoid` (~130 B).',
    exampleBefore:
      "import shortid from 'shortid';\nconst id = shortid.generate();",
    exampleAfter: 'const id = crypto.randomUUID();',
    quickFixAvailable: false,
  },
  'chalk': {
    alternative: 'picocolors',
    alternativeLabel: 'picocolors',
    estimatedBeforeSize: 14000,
    estimatedBeforeGzip: 5000,
    estimatedAfterSize: 2600,
    estimatedAfterGzip: 1100,
    whyItMatters:
      '`picocolors` is ~4x smaller than `chalk` with zero dependencies and faster startup.',
    solution: "Replace 'chalk' with 'picocolors' for terminal colors.",
    exampleBefore:
      "import chalk from 'chalk';\nconsole.log(chalk.green('Done'));",
    exampleAfter:
      "import pc from 'picocolors';\nconsole.log(pc.green('Done'));",
    quickFixAvailable: false,
  },
  'colors': {
    alternative: 'picocolors',
    alternativeLabel: 'picocolors',
    estimatedBeforeSize: 18000,
    estimatedBeforeGzip: 6000,
    estimatedAfterSize: 2600,
    estimatedAfterGzip: 1100,
    whyItMatters:
      '`colors` mutates `String.prototype` and is much heavier than `picocolors`.',
    solution:
      'Switch to `picocolors` (~1.1 KB gzipped, zero prototype mutation).',
    exampleBefore: "import 'colors';\nconsole.log('Done'.green);",
    exampleAfter:
      "import pc from 'picocolors';\nconsole.log(pc.green('Done'));",
    quickFixAvailable: false,
  },
  'ora': {
    alternative: 'nanospinner',
    alternativeLabel: 'nanospinner',
    estimatedBeforeSize: 22000,
    estimatedBeforeGzip: 7500,
    estimatedAfterSize: 1800,
    estimatedAfterGzip: 800,
    whyItMatters:
      '`ora` pulls in several transitive dependencies; `nanospinner` provides a similar spinner API at a fraction of the size.',
    solution: 'Replace `ora` with `nanospinner` for lightweight CLI spinners.',
    exampleBefore:
      "import ora from 'ora';\nconst spinner = ora('Loading').start();",
    exampleAfter:
      "import { createSpinner } from 'nanospinner';\nconst spinner = createSpinner('Loading').start();",
    quickFixAvailable: false,
  },
  'numeral': {
    alternative: 'Intl.NumberFormat',
    alternativeLabel: 'Native Intl.NumberFormat',
    estimatedBeforeSize: 24000,
    estimatedBeforeGzip: 8000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'All modern browsers and Node.js support `Intl.NumberFormat` natively for currency, percentage, and compact number formatting.',
    solution: 'Use `new Intl.NumberFormat(...)` (0 KB bundle cost).',
    exampleBefore:
      "import numeral from 'numeral';\nnumeral(1234.5).format('$0,0.00');",
    exampleAfter:
      "new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(1234.5);",
    quickFixAvailable: false,
  },
  'crypto-js': {
    alternative: 'Web Crypto API / node:crypto',
    alternativeLabel: 'Native Web Crypto API',
    estimatedBeforeSize: 65000,
    estimatedBeforeGzip: 20000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`crypto-js` is unmaintained and bundles software crypto implementations that browsers and Node.js provide natively in hardware-accelerated APIs.',
    solution: 'Use `crypto.subtle` (Web Crypto API) or `node:crypto` (0 KB).',
    exampleBefore: "import CryptoJS from 'crypto-js';",
    exampleAfter:
      "await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));",
    quickFixAvailable: false,
  },
  'bluebird': {
    alternative: 'Native Promise',
    alternativeLabel: 'Native Promise + async/await',
    estimatedBeforeSize: 80000,
    estimatedBeforeGzip: 24000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Native V8/browser Promises and `async/await` are faster and require zero bundle size.',
    solution: 'Replace `bluebird` with standard `Promise` and `async/await`.',
    exampleBefore: "import Promise from 'bluebird';",
    exampleAfter: '// Use built-in Promise and async/await',
    quickFixAvailable: false,
  },
  'joi': {
    alternative: 'valibot / zod',
    alternativeLabel: 'valibot or zod',
    estimatedBeforeSize: 145000,
    estimatedBeforeGzip: 42000,
    estimatedAfterSize: 5000,
    estimatedAfterGzip: 1800,
    whyItMatters:
      'Joi is designed for Node.js servers and adds ~145 KB minified if bundled into frontend code.',
    solution:
      'Use `valibot` (~1.8 KB gzipped, tree-shakeable) or `zod` for client/full-stack schema validation.',
    exampleBefore: "import Joi from 'joi';",
    exampleAfter: "import * as v from 'valibot';",
    quickFixAvailable: false,
  },
  'yup': {
    alternative: 'valibot',
    alternativeLabel: 'valibot',
    estimatedBeforeSize: 42000,
    estimatedBeforeGzip: 13000,
    estimatedAfterSize: 4000,
    estimatedAfterGzip: 1400,
    whyItMatters:
      '`valibot` offers modular, tree-shakeable schema validation that is up to ~90% smaller than `yup`.',
    solution: 'Consider `valibot` for bundle-sensitive form validation.',
    exampleBefore: "import * as yup from 'yup';",
    exampleAfter: "import * as v from 'valibot';",
    quickFixAvailable: false,
  },
  'validator': {
    alternative: 'Native URL / Regex / valibot',
    alternativeLabel: 'Native APIs or valibot',
    estimatedBeforeSize: 58000,
    estimatedBeforeGzip: 18000,
    estimatedAfterSize: 2000,
    estimatedAfterGzip: 800,
    whyItMatters:
      'Importing the full `validator` package pulls in dozens of string validators you may not use.',
    solution:
      'Use `new URL()` for URL checks, simple regexes, or cherry-picked `validator/lib/<fn>`.',
    exampleBefore: "import validator from 'validator';\nvalidator.isURL(str);",
    exampleAfter: 'try { new URL(str); } catch { /* invalid */ }',
    quickFixAvailable: false,
  },
  'url-parse': {
    alternative: 'Native URL',
    alternativeLabel: 'Built-in URL()',
    estimatedBeforeSize: 15000,
    estimatedBeforeGzip: 5000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'WHATWG `new URL()` and `URLSearchParams` are built into all browsers and Node.js.',
    solution: 'Use `new URL(input)` instead of `url-parse` (0 KB).',
    exampleBefore: "import parse from 'url-parse';\nconst parsed = parse(url);",
    exampleAfter: 'const parsed = new URL(url);',
    quickFixAvailable: false,
  },
  'querystring': {
    alternative: 'URLSearchParams',
    alternativeLabel: 'Built-in URLSearchParams',
    estimatedBeforeSize: 6000,
    estimatedBeforeGzip: 2200,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`querystring` is legacy in Node.js and adds unnecessary polyfill weight in browsers.',
    solution: 'Use standard `new URLSearchParams()` (0 KB).',
    exampleBefore: "import qs from 'querystring';\nqs.stringify({ a: 1 });",
    exampleAfter: 'new URLSearchParams({ a: 1 }).toString();',
    quickFixAvailable: false,
  },
  'deepmerge': {
    alternative: 'structuredClone / Object spread',
    alternativeLabel: 'Native structuredClone() / spread',
    estimatedBeforeSize: 7000,
    estimatedBeforeGzip: 2500,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'For shallow merges or deep cloning, modern JS provides `{ ...a, ...b }` and `structuredClone()` natively.',
    solution:
      'Use `structuredClone(obj)` for deep clones or object spread for shallow merges.',
    exampleBefore: "import merge from 'deepmerge';",
    exampleAfter: 'const copy = structuredClone(obj);',
    quickFixAvailable: false,
  },
  'eventemitter3': {
    alternative: 'mitt / EventTarget',
    alternativeLabel: 'mitt (~200B) or EventTarget',
    estimatedBeforeSize: 8000,
    estimatedBeforeGzip: 2800,
    estimatedAfterSize: 500,
    estimatedAfterGzip: 250,
    whyItMatters:
      'For lightweight pub/sub events, `mitt` (~200 B) or native `EventTarget` (0 KB) avoids extra overhead.',
    solution: 'Use `mitt` or native `EventTarget`.',
    exampleBefore: "import EventEmitter from 'eventemitter3';",
    exampleAfter: "import mitt from 'mitt';\nconst emitter = mitt();",
    quickFixAvailable: false,
  },
  'rxjs': {
    alternative: 'Targeted rxjs imports / AbortController',
    alternativeLabel: 'Native EventTarget / AbortController',
    estimatedBeforeSize: 95000,
    estimatedBeforeGzip: 28000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Importing broad RxJS utilities for simple async or event flows adds substantial bundle weight.',
    solution:
      'For simple cancellation or events, use native `AbortController` and `EventTarget`, or ensure strict tree-shaking.',
    exampleBefore: "import { fromEvent } from 'rxjs';",
    exampleAfter: 'const controller = new AbortController();',
    quickFixAvailable: false,
  },
  // Python package recommendations
  'requests': {
    alternative: 'httpx / urllib.request',
    alternativeLabel: 'httpx (async-ready) or stdlib urllib.request',
    estimatedBeforeSize: 120000,
    estimatedBeforeGzip: 36000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`requests` is synchronous-only and adds external dependency weight when simple HTTP calls can use `urllib.request` (stdlib) or modern `httpx`.',
    solution:
      'Use `urllib.request` for zero-dependency HTTP calls, or `httpx` if you need async/HTTP2 support.',
    exampleBefore:
      "import requests\nres = requests.get('https://api.example.com')",
    exampleAfter:
      "import urllib.request\nwith urllib.request.urlopen('https://api.example.com') as res: ...",
    quickFixAvailable: false,
  },
  'nose': {
    alternative: 'pytest / unittest',
    alternativeLabel: 'pytest or stdlib unittest',
    estimatedBeforeSize: 220000,
    estimatedBeforeGzip: 65000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`nose` is unmaintained and incompatible with modern Python 3.10+ versions.',
    solution: 'Migrate test suites to `pytest` or built-in `unittest`.',
    exampleBefore: 'import nose',
    exampleAfter: 'import pytest',
    quickFixAvailable: false,
  },
  'bs4': {
    alternative: 'selectolax / stdlib html.parser',
    alternativeLabel: 'selectolax or stdlib html.parser',
    estimatedBeforeSize: 180000,
    estimatedBeforeGzip: 54000,
    estimatedAfterSize: 25000,
    estimatedAfterGzip: 9000,
    whyItMatters:
      '`beautifulsoup4` builds a heavy Python object tree in memory for large HTML documents.',
    solution:
      'Use `selectolax` (Cython/Modest) for fast, low-memory HTML parsing or stdlib `html.parser` for simple extraction.',
    exampleBefore:
      "from bs4 import BeautifulSoup\nsoup = BeautifulSoup(html, 'html.parser')",
    exampleAfter:
      'from selectolax.parser import HTMLParser\ntree = HTMLParser(html)',
    quickFixAvailable: false,
  },
  'pandas': {
    alternative: 'polars / stdlib csv',
    alternativeLabel: 'polars or stdlib csv',
    estimatedBeforeSize: 45000000,
    estimatedBeforeGzip: 12000000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`pandas` is a heavy dependency (~45+ MB installed) with high memory overhead for simple CSV/tabular tasks.',
    solution:
      'For simple CSV reading/writing, use Python stdlib `csv` (0 bytes). For large datasets, consider `polars` for lower memory usage.',
    exampleBefore: "import pandas as pd\ndf = pd.read_csv('data.csv')",
    exampleAfter:
      "import csv\nwith open('data.csv') as f: rows = list(csv.DictReader(f))",
    quickFixAvailable: false,
  },
  'pytz': {
    alternative: 'zoneinfo (Python 3.9+ stdlib)',
    alternativeLabel: 'stdlib zoneinfo',
    estimatedBeforeSize: 900000,
    estimatedBeforeGzip: 240000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`pytz` bundles a large legacy timezone database and has non-standard `.localize()` semantics.',
    solution:
      'Use Python 3.9+ built-in `zoneinfo.ZoneInfo` (0 bytes external dependency).',
    exampleBefore: "import pytz\ntz = pytz.timezone('America/New_York')",
    exampleAfter:
      "from zoneinfo import ZoneInfo\ntz = ZoneInfo('America/New_York')",
    quickFixAvailable: false,
  },
  'six': {
    alternative: 'Native Python 3',
    alternativeLabel: 'Native Python 3 syntax',
    estimatedBeforeSize: 34000,
    estimatedBeforeGzip: 10000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      '`six` is a Python 2/3 compatibility shim that is unnecessary in Python 3.',
    solution: 'Remove `six` and use standard Python 3 built-ins directly.',
    exampleBefore: 'import six\nif isinstance(x, six.string_types): ...',
    exampleAfter: 'if isinstance(x, str): ...',
    quickFixAvailable: false,
  },
  'body-parser': {
    alternative: 'express.json()',
    alternativeLabel: 'Built-in express.json()',
    estimatedBeforeSize: 22000,
    estimatedBeforeGzip: 7500,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Express 4.16+ includes `express.json()` and `express.urlencoded()` built in, making `body-parser` redundant.',
    solution: 'Replace `bodyParser.json()` with `express.json()`.',
    exampleBefore:
      "import bodyParser from 'body-parser';\napp.use(bodyParser.json());",
    exampleAfter: 'app.use(express.json());',
    quickFixAvailable: false,
  },
  'mkdirp': {
    alternative: 'fs.mkdir({ recursive: true })',
    alternativeLabel: 'Native fs.mkdir({ recursive: true })',
    estimatedBeforeSize: 12000,
    estimatedBeforeGzip: 4000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Node.js 10.12+ supports recursive directory creation natively in `fs` / `fs/promises`.',
    solution:
      'Use `fs.mkdirSync(dir, { recursive: true })` or `await fs.promises.mkdir(dir, { recursive: true })`.',
    exampleBefore:
      "import mkdirp from 'mkdirp';\nawait mkdirp('./dist/assets');",
    exampleAfter:
      "import { mkdir } from 'node:fs/promises';\nawait mkdir('./dist/assets', { recursive: true });",
    quickFixAvailable: false,
  },
  'rimraf': {
    alternative: 'fs.rm({ recursive: true, force: true })',
    alternativeLabel: 'Native fs.rm({ recursive: true, force: true })',
    estimatedBeforeSize: 18000,
    estimatedBeforeGzip: 6000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Node.js 14.14+ includes `fs.rm(..., { recursive: true, force: true })` natively.',
    solution: 'Replace `rimraf` with `node:fs/promises` `rm()`.',
    exampleBefore: "import { rimraf } from 'rimraf';\nawait rimraf('./dist');",
    exampleAfter:
      "import { rm } from 'node:fs/promises';\nawait rm('./dist', { recursive: true, force: true });",
    quickFixAvailable: false,
  },
  'lucide-react': {
    alternative: 'Direct icon imports / SVG sprites',
    alternativeLabel: 'Individual icon imports',
    estimatedBeforeSize: 420000,
    estimatedBeforeGzip: 95000,
    estimatedAfterSize: 3000,
    estimatedAfterGzip: 1200,
    whyItMatters:
      'Importing from the barrel entry or disabling tree-shaking can pull hundreds of unused SVG icon components into your bundle.',
    solution:
      'Ensure tree-shaking is enabled or import specific icons directly.',
    exampleBefore: "import * as Icons from 'lucide-react';",
    exampleAfter: "import { Search, Trash2 } from 'lucide-react';",
    quickFixAvailable: false,
  },
  'react-icons': {
    alternative: '@react-icons/all-files or SVG sprites',
    alternativeLabel: 'Targeted icon subpaths / inline SVG',
    estimatedBeforeSize: 280000,
    estimatedBeforeGzip: 75000,
    estimatedAfterSize: 3000,
    estimatedAfterGzip: 1200,
    whyItMatters:
      'Large icon packs can bloat client bundles when barrel-imported without strict tree-shaking.',
    solution:
      'Import only the specific icon set subpath or use lightweight inline SVGs.',
    exampleBefore: "import { FaBeer } from 'react-icons/fa';",
    exampleAfter: '// Use inline SVG or @react-icons/all-files/fa/FaBeer',
    quickFixAvailable: false,
  },
  'immutable': {
    alternative: 'immer / structuredClone',
    alternativeLabel: 'immer (~5KB) or native spread',
    estimatedBeforeSize: 64000,
    estimatedBeforeGzip: 18000,
    estimatedAfterSize: 5000,
    estimatedAfterGzip: 2000,
    whyItMatters:
      '`immutable` adds ~64 KB minified and requires custom data structures instead of plain JS objects/arrays.',
    solution:
      'Use `immer` (~5 KB) or native spread/structuredClone with plain JS objects.',
    exampleBefore: "import { Map } from 'immutable';\nconst m = Map({ a: 1 });",
    exampleAfter: "import { produce } from 'immer';",
    quickFixAvailable: false,
  },
  '@fortawesome/fontawesome-free': {
    alternative: 'SVG sprites / lucide-react',
    alternativeLabel: 'Inline SVG or lucide-react',
    estimatedBeforeSize: 520000,
    estimatedBeforeGzip: 140000,
    estimatedAfterSize: 4000,
    estimatedAfterGzip: 1500,
    whyItMatters:
      'Importing the full FontAwesome bundle ships hundreds of unused icons and CSS/font assets.',
    solution: 'Import only the individual SVG icons you use.',
    exampleBefore: "import '@fortawesome/fontawesome-free/css/all.css';",
    exampleAfter: '// Import only specific SVG icons',
    quickFixAvailable: false,
  },
};

function computeBeforeAfter(
  beforeSize,
  beforeGzip,
  afterSize,
  afterGzip,
  isBeforeMeasured,
) {
  const safeBeforeSize = Math.max(0, beforeSize || 0);
  const safeBeforeGzip = Math.max(0, beforeGzip || 0);
  const safeAfterSize = Math.min(safeBeforeSize, Math.max(0, afterSize || 0));
  const safeAfterGzip = Math.min(safeBeforeGzip, Math.max(0, afterGzip || 0));
  const savingsBytes = Math.max(0, safeBeforeSize - safeAfterSize);
  const savingsGzip = Math.max(0, safeBeforeGzip - safeAfterGzip);
  const savingsPercent =
    safeBeforeSize > 0 ? Math.round((savingsBytes / safeBeforeSize) * 100) : 0;

  return {
    beforeSize: safeBeforeSize,
    beforeGzip: safeBeforeGzip,
    afterSize: safeAfterSize,
    afterGzip: safeAfterGzip,
    savingsBytes,
    savingsGzip,
    savingsPercent,
    isBeforeMeasured,
    isAfterEstimated: true,
  };
}

/**
 * Build optimization recommendations from analyzed package sizes, unused imports, and memory warnings.
 */
function getOptimizationRecommendations({
  analyzedPackages = [],
  unusedImports = [],
  memoryWarnings = [],
} = {}) {
  const recommendations = [];

  // 1. Package alternative recommendations
  analyzedPackages.forEach(pkg => {
    const rawName = pkg.name || '';
    const rootName = normalizePackageName(rawName);
    if (!rootName) {
      return;
    }
    // If already cherry-picked (e.g. 'lodash/debounce'), don't recommend cherry-picking again
    if (rootName === 'lodash' && rawName !== 'lodash') {
      return;
    }

    const rule = PACKAGE_ALTERNATIVES[rootName];
    if (!rule) {
      return;
    }

    const isBeforeMeasured = typeof pkg.size === 'number' && pkg.size > 0;
    const beforeSize = isBeforeMeasured ? pkg.size : rule.estimatedBeforeSize;
    const beforeGzip = isBeforeMeasured ? pkg.gzip : rule.estimatedBeforeGzip;

    const comparison = computeBeforeAfter(
      beforeSize,
      beforeGzip,
      rule.estimatedAfterSize,
      rule.estimatedAfterGzip,
      isBeforeMeasured,
    );

    recommendations.push({
      id: `alt:${pkg.fileName || ''}:${pkg.line || 0}:${rawName}`,
      category: 'alternative-package',
      packageName: rawName,
      rootPackageName: rootName,
      alternative: rule.alternativeLabel,
      title: `Replace '${rawName}' with ${rule.alternativeLabel}`,
      problem: `'${rawName}' is a heavy dependency in this file.`,
      whyItMatters: rule.whyItMatters,
      solution: rule.solution,
      exampleBefore: rule.exampleBefore,
      exampleAfter: rule.exampleAfter,
      fileName: pkg.fileName,
      line: pkg.line,
      comparison,
      quickFixAvailable: Boolean(rule.quickFixAvailable),
      fixType: rule.fixType || null,
    });
  });

  // 2. Unused import recommendations
  unusedImports.forEach(unused => {
    const matchedPkg = analyzedPackages.find(
      p => p.fileName === unused.fileName && p.line === unused.importLine,
    );
    const isFullRemoval = unused.totalSpecifiers <= 1;
    const isBeforeMeasured =
      isFullRemoval &&
      matchedPkg &&
      typeof matchedPkg.size === 'number' &&
      matchedPkg.size > 0;

    const comparison = isBeforeMeasured
      ? computeBeforeAfter(matchedPkg.size, matchedPkg.gzip, 0, 0, true)
      : null;

    recommendations.push({
      id: `unused:${unused.fileName || ''}:${unused.line}:${unused.localName}`,
      category: 'unused-import',
      packageName: unused.packageName,
      title: `Remove unused import '${unused.localName}'`,
      problem: unused.message,
      whyItMatters:
        'Unused imports clutter code, slow down TypeScript/bundler parsing, and can prevent dead-code elimination if the module has side effects.',
      solution: `Remove '${unused.localName}' from '${unused.packageName}'.`,
      exampleBefore: `import { ${unused.localName} } from '${unused.packageName}';`,
      exampleAfter: '// Import removed',
      fileName: unused.fileName,
      line: unused.line,
      unusedInfo: unused,
      comparison,
      quickFixAvailable: true,
      fixType: 'remove-unused-import',
    });
  });

  // 3. Memory inefficiency recommendations
  memoryWarnings.forEach(warn => {
    recommendations.push({
      id: warn.id,
      category: 'memory-inefficiency',
      title: warn.title,
      problem: warn.message,
      whyItMatters: warn.whyItMatters,
      solution: warn.suggestion,
      fileName: warn.fileName,
      line: warn.line,
      comparison: null,
      isApproximate: true,
      quickFixAvailable: false,
    });
  });

  return recommendations;
}

/**
 * Project-level savings total. Recommendations are emitted per import site,
 * so the same package can appear in several files. A package's bundle weight
 * is only saved once, so keep the largest measured saving per package and
 * never report more savings than the measured analyzed size.
 */
function sumPotentialSavings(recommendations = [], totalSize = 0) {
  const savingsByPackage = new Map();
  for (const rec of recommendations) {
    const comparison = rec && rec.comparison;
    if (!comparison || !comparison.isBeforeMeasured) {
      continue;
    }
    const savings = Number(comparison.savingsBytes);
    if (!Number.isFinite(savings) || savings <= 0) {
      continue;
    }
    const rawName = rec.rootPackageName || rec.packageName;
    const key = normalizePackageName(rawName) || rawName || rec.id || rec.title;
    if (!key) {
      continue;
    }
    const existing = savingsByPackage.get(key) || 0;
    if (savings > existing) {
      savingsByPackage.set(key, savings);
    }
  }

  let total = 0;
  savingsByPackage.forEach(value => {
    total += value;
  });
  const cap = Number(totalSize);
  return Math.max(0, Math.min(total, Number.isFinite(cap) ? cap : 0));
}

module.exports = {
  PACKAGE_ALTERNATIVES,
  getOptimizationRecommendations,
  sumPotentialSavings,
};
