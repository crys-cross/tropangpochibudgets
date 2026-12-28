// Screenshots a page the way a visitor sees it, using real time and real scrolling.
//
//   node screenshot.mjs [url] [label] [options]
//
//   --widths=390,768,1440   viewport widths to capture (this is the default)
//   --wait=2500             ms to wait after load, for fonts, WebGL and intro motion
//   --popups                keep pop-ups open and capture only the first screen
//
// Each run gets its own folder: temporary screenshots/screenshot-N[-label]/
//   1440-full.png           whole page, for overall rhythm
//   1440-01.png, -02.png    one screen at a time, at readable size
//
// Needs Node 22+ and Chrome. No npm packages. Set CHROME_PATH if Chrome isn't found.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const [url = 'http://localhost:3000', label] = args.filter((a) => !a.startsWith('--'));
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const widths = option('widths', '390,768,1440').split(',').map(Number);
const settle = Number(option('wait', '2500'));
const keepPopups = args.includes('--popups');
const MAX_SCREENS = 25;

const unknown = args.filter((a) => a.startsWith('--') && !/^--(widths=|wait=|popups$)/.test(a));
if (unknown.length || widths.some((w) => !(w > 0)) || !(settle >= 0)) {
  console.error(`Bad option: ${unknown.join(' ') || 'widths and wait must be numbers'}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const heightFor = (width) => (width < 600 ? 844 : width < 1024 ? 1024 : 900);

function findChrome() {
  const paths = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/sbin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ];
  const found = paths.find((p) => p && existsSync(p));
  if (!found) throw new Error('Chrome not found. Set CHROME_PATH to its location.');
  return found;
}

function launchChrome(profile) {
  const chrome = spawn(findChrome(), [
    '--headless=new', '--no-sandbox', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    // Software WebGL, so 3D scenes render without a GPU.
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const port = new Promise((resolve, reject) => {
    let log = '';
    chrome.stderr.on('data', (chunk) => {
      log += chunk;
      const match = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/);
      if (match) resolve(match[1]);
    });
    chrome.on('error', reject);
    chrome.on('exit', () => reject(new Error(`Chrome closed early:\n${log.slice(-800)}`)));
    setTimeout(() => reject(new Error('Chrome took too long to start.')), 30_000).unref();
  });
  return { chrome, port };
}

async function connect(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (!msg.id) return listeners.get(msg.method)?.(msg.params);
    const { resolve, reject, timer } = pending.get(msg.id) ?? {};
    if (!resolve) return;
    clearTimeout(timer);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const call = ++id;
    const timer = setTimeout(() => {
      pending.delete(call);
      reject(new Error(`Chrome did not answer ${method} within 30 seconds.`));
    }, 30_000);
    pending.set(call, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: call, method, params }));
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { send, run, on: (method, fn) => listeners.set(method, fn) };
}

async function capture(page, width, dir) {
  const { send, run, on } = page;
  const height = heightFor(width);
  const save = async (name, params = {}) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...params });
    writeFileSync(join(dir, name), Buffer.from(data, 'base64'));
  };
  const scrollTo = (y) => run(`window.scrollTo({ top: ${y}, behavior: 'instant' })`);
  const pageHeight = () => run('document.documentElement.scrollHeight');

  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  const loaded = new Promise((resolve) => on('Page.loadEventFired', resolve));
  const { errorText } = await send('Page.navigate', { url });
  if (errorText) throw new Error(`Could not open ${url}: ${errorText}`);
  await Promise.race([loaded, sleep(60_000)]);
  await run('document.fonts.ready.then(() => true)');
  // Hide the Next.js dev badge, which would cover part of the design.
  await run(`document.head.insertAdjacentHTML('beforeend', '<style>nextjs-portal { display: none }</style>')`);
  await sleep(settle);

  if (keepPopups) {
    await save(`${width}-popup.png`);
    console.log(`${width}px: first screen with pop-ups`);
    return;
  }
  await run(`document.querySelectorAll('dialog[open]').forEach((d) => d.close())`);
  await sleep(300);

  // One screen at a time. This also triggers scroll reveals and lazy images.
  let shots = 0;
  for (let y = 0; y < (await pageHeight()) && shots < MAX_SCREENS; y += height) {
    await scrollTo(y);
    await sleep(1100);
    await save(`${width}-${String(++shots).padStart(2, '0')}.png`);
  }

  const total = await pageHeight();
  await scrollTo(0);
  await sleep(600);
  await save(`${width}-full.png`, {
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(total, 16_000), scale: 1 },
  });

  const contentWidth = await run('document.documentElement.scrollWidth');
  const notes = [];
  if (contentWidth > width) notes.push(`WARNING: page is ${contentWidth}px wide, so it scrolls sideways`);
  if (shots === MAX_SCREENS && total > MAX_SCREENS * height) notes.push(`stopped after ${MAX_SCREENS} screens`);
  if (total > 16_000) notes.push('full image cut at 16000px');
  console.log(`${width}px: ${shots} screens + full page${notes.length ? ` (${notes.join('; ')})` : ''}`);
}

try {
  const res = await fetch(url);
  if (!res.ok) console.warn(`WARNING: ${url} returned ${res.status}`);
} catch {
  console.error(`Nothing is answering at ${url}. Start the dev server first.`);
  process.exit(1);
}

const root = join(process.cwd(), 'temporary screenshots');
mkdirSync(root, { recursive: true });
const last = Math.max(0, ...readdirSync(root).map((f) => Number(f.match(/^screenshot-(\d+)/)?.[1] ?? 0)));
const dir = join(root, `screenshot-${last + 1}${label ? `-${label}` : ''}`);
mkdirSync(dir);

// Each width gets its own Chrome, so they can run at once. Tabs sharing one Chrome
// don't work: it can stop painting the ones in the background.
async function captureWidth(width) {
  const profile = mkdtempSync(join(tmpdir(), 'screenshot-chrome-'));
  const { chrome, port } = launchChrome(profile);
  let page;
  try {
    page = await connect(await port);
    await page.send('Page.enable');
    await capture(page, width, dir);
  } catch (error) {
    console.error(`${width}px failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const closed = new Promise((resolve) => chrome.once('exit', resolve));
      // A clean close lets Chrome's helper processes finish writing to the profile.
      if (page) page.send('Browser.close').catch(() => {});
      else chrome.kill();
      await Promise.race([closed, sleep(5000)]);
      if (chrome.exitCode === null) chrome.kill('SIGKILL');
    }
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.warn(`Could not remove Chrome's temporary folder: ${profile}`);
    }
  }
}

await Promise.all(widths.map(captureWidth));
console.log(dir);
process.exit();
