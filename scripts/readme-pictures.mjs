// Takes the pictures of the READMEs. In each language: the tool in use and the change history being drafted, as
// animations; what is drafted of four more kinds of files, one after the other; and five stills.
// Needed again whenever the result page looks different.
//
//   npm run build && npm run preview -- --port 4173
//   PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/readme-pictures.mjs http://localhost:4173/ [ja en zh] [use draft part electric members contract stills]
//   →  .github/readme-*.gif, .github/readme-*.png; all of them, or those that are named
//
// What the AI writes in them it did write: its answers about these samples are kept in lib/readme-answers.json, and
// given again. With a key in ANTHROPIC_API_KEY it is asked anew, and they are written there. The page never gets the
// key: it is put in on the way out.
//
// Playwright (with Chrome) and ffmpeg have to be on the machine. They are not dependencies: nothing else uses them.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { readmeSamples } from './lib/readme-samples.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const run = promisify(execFile);
const ffmpeg = (...args) => run('ffmpeg', ['-y', '-v', 'error', ...args]);

const [address = 'http://localhost:4173/', ...asked] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '.github');

/** The service and the model that are filled in, and what it answered: by the language, the sample and the changes asked about. */
const SERVICE = 'https://api.anthropic.com/v1';
const MODEL = 'claude-sonnet-5-6';
const ANSWERS = join(here, 'lib', 'readme-answers.json');
const answers = JSON.parse(await readFile(ANSWERS, 'utf8').catch(() => '{}'));
const key = process.env.ANTHROPIC_API_KEY?.trim();

/** What the files are called in the pictures, the buttons to press as the page names them, and where the notes of the plan begin. */
const WORDS = {
  ja: {
    files: { plan: ['1階平面図_初版', '1階平面図_変更1'], part: ['シャフトホルダ_A', 'シャフトホルダ_B'], electric: ['電気設備図_初版', '電気設備図_変更1'], members: ['部材リスト_初版', '部材リスト_変更1'], contract: ['契約書_案1', '契約書_案2'] },
    single: '単体',
    side: '並列',
    overlay: '重ね',
    fold: 'たたむ',
    note: '設計に確認',
    notesAt: 90,
  },
  en: {
    files: { plan: ['A-104_A', 'A-104_B'], part: ['Shaft holder rev A', 'Shaft holder rev B'], electric: ['E-105 rev A', 'E-105 rev B'], members: ['S-201 rev B', 'S-201 rev C'], contract: ['Contract draft 1', 'Contract draft 2'] },
    single: 'Single',
    side: 'Side by side',
    overlay: 'Overlay',
    fold: 'Hide the crops',
    note: 'Ask the engineer',
    notesAt: 90,
  },
  zh: {
    files: { plan: ['一层平面图_A版', '一层平面图_B版'], part: ['轴支座_A版', '轴支座_B版'], electric: ['电气平面图_A版', '电气平面图_B版'], members: ['构件表_B版', '构件表_C版'], contract: ['合同_第一稿', '合同_第二稿'] },
    single: '单页',
    side: '并排',
    overlay: '叠加',
    fold: '收起',
    note: '问设计',
    notesAt: 130,
  },
};

/** The items the pictures show. src/engine/readme.test.ts holds the lists they are numbers in. */
const WINDOW = 4;
const PARTITION = 5;
const DOOR = 7;
const SCHEDULE = 8;
const NOTE = 9;
const PAYMENT = 3;
/** What is shown of each other kind of file: how it is compared, who drafts, and the items one after the other. */
const DRAFTED = {
  part: { kind: 'fixed', by: 'ai', items: [5, 3, 6] },
  electric: { kind: 'fixed', by: 'tool', items: [2, 4, 3] },
  members: { kind: 'fixed', by: 'tool', items: [2, 4, 3] },
  contract: { kind: 'flow', by: 'ai', items: [PAYMENT, 2, 5] },
};

const languages = asked.filter((name) => name in WORDS);

const WIDTH = 1280;
const HEIGHT = 760;
/** The animation is shown 838 pixels wide on GitHub: this is sharp on a screen with two dots to the pixel. */
const FILM_SCALE = 1.31;
const BAR = 44;
/** The strips are 980 pixels of the page wide, and as wide on GitHub as the animation. */
const STRIP_SCALE = 1.71;

const item = (page, n) => page.locator('.item-number', { hasText: new RegExp(`^#${n}$`) }).first();
/** Into the middle of the list: at its top a line can be under the heading of its page. */
const show = async (page, n) => {
  await item(page, n).evaluate((line) => line.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
};
const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const middle = async (target, dx = 0) => {
  const box = await target.boundingBox();
  return [box.x + box.width / 2 + dx, box.y + box.height / 2];
};
/** The mark of an item that is gone to flashes for 0.9 seconds: the picture is taken once it is at rest. */
const press = async (page, target) => {
  await target.click();
  await page.waitForTimeout(1000);
};

/**
 * The result page of two files. The tool finds out itself how to compare them, and asks where it cannot
 * tell (two pages of a contract): `kind` is what to answer then, 'fixed' or 'flow'.
 */
async function compare(browser, lang, kind, files, { height = HEIGHT, scale = 2 } = {}) {
  // The pointer of the animation is laid over the page with styles of its own, which its policy would refuse.
  const context = await browser.newContext({ viewport: { width: WIDTH, height }, deviceScaleFactor: scale, bypassCSP: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${address}?lang=${lang}`);
  await page.locator('input[type=file]').first().setInputFiles(files);
  await page.waitForFunction(() => document.querySelector('.item-number, .ask-option') !== null);
  const asked = page.locator('.ask-option');
  if ((await asked.count()) > 0) await asked.nth(kind === 'flow' ? 1 : 0).click();
  await page.waitForFunction(() => document.querySelector('.item-number') !== null);
  await page.waitForTimeout(900);
  return page;
}

async function drag(page, [x, y], dx, dy) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(700);
}

/** Fewer colours, so that a picture is a quarter of its size. `filter` cuts or frames it first. */
const save = (from, name, filter) =>
  ffmpeg(
    '-i', from,
    '-filter_complex', `${filter},split[a][b];[a]palettegen=max_colors=200:stats_mode=full[p];[b][p]paletteuse=dither=none`,
    '-frames:v', '1', '-update', '1', join(out, name),
  );
/** In pixels of the page. The pictures have two dots to each. */
const cut = (x, y, width, height) => `crop=${width * 2}:${height * 2}:${x * 2}:${y * 2}`;

async function stills(browser, lang, work, { plan: planFiles, contract: contractFiles }) {
  const words = WORDS[lang];
  const plan = (options) => compare(browser, lang, 'fixed', planFiles, options);
  const shot = (name) => join(work, `${name}.png`);

  const door = async () => {
    const page = await plan();
    await press(page, item(page, DOOR));
    await press(page, button(page, words.side));
    await press(page, page.getByRole('button', { name: words.fold }).last());
    await page.mouse.move(245, 330);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(600);
    await drag(page, [300, 520], 0, 70);
    await page.screenshot({ path: shot('door') });
    await save(shot('door'), `readme-${lang}-door.png`, cut(0, 46, 980, 588));
  };
  const cells = async () => {
    const page = await plan({ height: 800 });
    await press(page, item(page, SCHEDULE));
    await drag(page, [420, 560], 60, 0);
    await page.screenshot({ path: shot('table') });
    await press(page, item(page, NOTE));
    await page.screenshot({ path: shot('note') });
    await save(shot('table'), `readme-${lang}-table.png`, cut(8, 100, 640, 384));
    await save(shot('note'), `readme-${lang}-note.png`, cut(words.notesAt, 160, 570, 342));
  };
  const list = async () => {
    const page = await plan({ height: 1150 });
    await page.mouse.move(400, 300);
    const row = (n) => page.locator('.item', { has: item(page, n) }).first().boundingBox();
    const [first, last] = [await row(DOOR - 1), await row(NOTE)];
    const height = 178;
    const y = (first.y + last.y + last.height - height) / 2;
    await page.screenshot({ path: shot('list'), clip: { x: 982, y, width: 296, height } });
    await save(shot('list'), `readme-${lang}-list.png`, 'null');
  };
  const contract = async () => {
    const page = await compare(browser, lang, 'flow', contractFiles);
    await press(page, button(page, words.single));
    await press(page, item(page, PAYMENT));
    await page.screenshot({ path: shot('document') });
    // The page is as white as GitHub: without a frame nobody sees where it ends.
    await save(shot('document'), `readme-${lang}-document.png`, 'drawbox=x=0:y=0:w=iw:h=ih:color=0xb9bec5:t=3');
  };
  await Promise.all([door(), cells(), list(), contract()]);
}

/** Runs in the page: a pointer, and the key that is pressed. */
function layFilm() {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:99999;font-family:system-ui,sans-serif';
  layer.innerHTML =
    '<svg id="film-hand" width="26" height="30" viewBox="0 0 26 30" style="position:absolute;filter:drop-shadow(0 1px 2px #0006)">' +
    '<path d="M3 2v21l5.6-5 3.6 8.6 4.2-1.8-3.6-8.4h7.6z" fill="#1f1f1e" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>' +
    '<div id="film-key" style="position:absolute;display:none;left:50%;bottom:38px;transform:translateX(-50%);background:#1f1f1ee6;' +
    'color:#fff;border-radius:9px;padding:9px 22px;font-size:19px;font-weight:600"></div>';
  document.body.append(layer);
}

/** Pictures of the page one after the other, each with how long it is shown, and the pointer that goes over it. */
async function camera(page, work, name) {
  await page.evaluate(layFilm);
  const frames = [];
  const shoot = async (ms, clip) => {
    const path = join(work, `${name}-${String(frames.length).padStart(3, '0')}.png`);
    await page.screenshot({ path, clip });
    // Now and then Chrome saves one with a transparent channel, and ffmpeg would start the animation over there.
    if ((await readFile(path))[25] !== 2) {
      await ffmpeg('-i', path, '-pix_fmt', 'rgb24', '-update', '1', `${path}.png`);
      await writeFile(path, await readFile(`${path}.png`));
    }
    frames.push({ path, ms });
  };
  let at = [0, 0];
  const put = async (to) => {
    at = to;
    await page.mouse.move(...to);
    await page.evaluate(([x, y]) => {
      const hand = document.getElementById('film-hand');
      Object.assign(hand.style, { left: `${x - 3}px`, top: `${y - 2}px` });
      // A window of the page lies over everything else: the pointer has to be in it to be seen.
      const over = document.querySelector('dialog[open]') ?? document.body;
      const layer = hand.parentElement;
      if (layer.parentElement !== over) over.append(layer);
    }, to);
  };
  const go = async (to, steps) => {
    const from = at;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const eased = t * t * (3 - 2 * t);
      await put([from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased]);
      await shoot(60);
    }
  };
  const cap = (text) =>
    page.evaluate((shown) => {
      const key = document.getElementById('film-key');
      key.style.display = shown ? 'block' : 'none';
      key.textContent = shown;
    }, text);
  /** Goes there, presses, and waits for what comes of it. */
  const click = async (target, steps, dx = 0, wait = 500) => {
    await go(await middle(target, dx), steps);
    await page.mouse.click(...at);
    await page.waitForTimeout(wait);
    await put(at);
  };
  /** The animation; `bar`: with the top of a browser window over it. */
  const save = async (file, bar) => {
    const lines = frames.map(({ path, ms }) => `file '${path}'\nduration ${ms / 1000}`);
    await writeFile(join(work, `${name}.txt`), `${lines.join('\n')}\nfile '${frames.at(-1).path}'\n`);
    const height = Math.round(BAR * FILM_SCALE);
    const framed = bar
      ? `[0:v]format=gbrp,pad=iw:ih+${height}:0:${height}[page];[1:v]format=gbrp[bar];[page][bar]overlay=0:0:format=gbrp,format=rgb24,`
      : '[0:v]format=rgb24,';
    await ffmpeg(
      '-f', 'concat', '-safe', '0', '-i', join(work, `${name}.txt`), ...(bar ? ['-i', bar] : []),
      '-filter_complex',
      `${framed}drawbox=x=0:y=0:w=iw:h=ih:color=0xb9bec5:t=2,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];` +
        '[b][p]paletteuse=dither=none:diff_mode=rectangle',
      '-fps_mode', 'vfr', '-loop', '0', join(out, file),
    );
  };
  return { shoot, put, go, cap, click, save };
}

/**
 * The tool in use: the result, a door held against its old version, three items marked. Under twenty seconds.
 * It begins with the result, which is what is seen of it while it loads or where animations are off.
 */
async function film(browser, lang, work, files, bar) {
  const words = WORDS[lang];
  const page = await compare(browser, lang, 'fixed', files.plan, { scale: FILM_SCALE });
  const { shoot, put, go, cap, click, save } = await camera(page, work, 'film');

  await put([610, 430]);
  await shoot(2200);

  await go(await middle(item(page, DOOR - 1), -120), 5);
  await show(page, DOOR);
  await click(item(page, DOOR), 2, -120, 700);
  await shoot(1500);
  for (let i = 0; i < 2; i++) {
    await cap('Space');
    await page.keyboard.down('Space');
    await page.waitForTimeout(350);
    await shoot(800);
    await page.keyboard.up('Space');
    await cap('');
    await page.waitForTimeout(350);
    await shoot(800);
  }

  await click(button(page, words.overlay), 5, 0, 600);
  await shoot(1700);
  await click(button(page, words.single), 3);
  await shoot(500);
  await go([870, 470], 4);

  for (const [key, ms] of [['a', 1400], ['a', 1300], ['r', 700]]) {
    await cap(key.toUpperCase());
    await shoot(350);
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
    await cap('');
    await page.waitForTimeout(700);
    await shoot(ms);
  }
  for (const letter of words.note) {
    await page.keyboard.type(letter);
    await shoot(110);
  }
  await shoot(900);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  await shoot(1800);
  await save(`readme-${lang}.gif`, bar);
}

/** Answers for the AI service: what it said of this sample, or what it says now if there is a key. Not before `ready`. */
async function serve(page, name, ready = Promise.resolve()) {
  await page.context().route(`${SERVICE}/messages`, async (route) => {
    const request = route.request();
    const asked = JSON.parse(request.postData()).messages[0].content.at(-1).text.match(/changes: ([\d, ]+)/)[1];
    const id = `${name} ${asked}`;
    if (key) {
      const response = await route.fetch({ headers: { ...request.headers(), 'x-api-key': key }, timeout: 60000 });
      if (!response.ok()) throw new Error(`${id}: ${response.status()}`);
      const { content, usage } = await response.json();
      answers[id] = JSON.parse(content.find(({ type }) => type === 'text').text.match(/\{[^]*\}/)[0]).changes;
      console.log(`${id}: ${usage.input_tokens} tokens in, ${usage.output_tokens} out`);
    }
    if (!answers[id]) throw new Error(`No answer is kept for ${id}: a key is needed`);
    await ready;
    await route.fulfill({
      json: { content: [{ type: 'text', text: JSON.stringify({ changes: answers[id] }) }], stop_reason: 'end_turn' },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
}
/** What is filled in for the AI. The key is none: a page in a picture has no need of one. */
const FILLED = [['ai-url', SERVICE], ['ai-key', 'not-a-key-only-dots-in-a-picture'], ['ai-model', MODEL]];

/** The change history of the plan: what the tool writes by itself, what is filled in for the AI, and what comes of it. */
async function draft(browser, lang, work, files, bar) {
  const page = await compare(browser, lang, 'fixed', files.plan, { scale: FILM_SCALE });
  let answer;
  await serve(page, `${lang} plan`, new Promise((resolve) => (answer = resolve)));
  const { shoot, put, go, click, save } = await camera(page, work, 'draft');

  await put([610, 430]);
  await shoot(1200);
  await click(page.locator('.ai-button'), 5);
  await shoot(1800);
  await click(page.locator('.ai-own button'), 4);
  await shoot(1500);
  for (const [name, value] of FILLED) {
    await click(page.locator(`[name=${name}]`), 2, -100, 100);
    await page.keyboard.insertText(value);
    await page.waitForTimeout(150);
    await shoot(700);
  }
  await click(page.locator('.ai-buttons .ai-go'), 4);
  await shoot(1300);
  answer();
  await page.locator('.ai-ended').waitFor();
  await page.waitForTimeout(200);
  await put([900, 600]);
  await shoot(1800);
  await click(page.locator('.ai-buttons button').first(), 3);
  for (const n of [DOOR, WINDOW, PARTITION]) {
    await show(page, n);
    await click(item(page, n), 4, -120, 700);
    await go([870, 470], 2);
    await shoot(2600);
  }
  await save(`readme-${lang}-draft.gif`, bar);
}

/** What is drafted of another kind of file: of a few changes, the place in both versions and the three texts under it. */
async function drafted(browser, lang, work, files, sample) {
  const { kind, by, items } = DRAFTED[sample];
  const page = await compare(browser, lang, kind, files[sample], { scale: STRIP_SCALE });
  await page.locator('.ai-button').click();
  if (by === 'tool') await page.locator('.ai-own button').click();
  else {
    await serve(page, `${lang} ${sample}`);
    for (const [name, value] of FILLED) await page.locator(`[name=${name}]`).fill(value);
    await page.locator('.ai-buttons .ai-go').click();
    await page.locator('.ai-ended').waitFor({ timeout: 60000 });
  }
  await page.locator('.ai-buttons button').first().click();
  const { shoot, save } = await camera(page, work, sample);
  await page.evaluate(() => document.getElementById('film-hand').remove());
  for (const n of items) {
    await show(page, n);
    await press(page, item(page, n));
    await page.mouse.move(400, 300);
    await page.waitForTimeout(300);
    const [crops, told] = [await page.locator('.crops').boundingBox(), await page.locator('.told').boundingBox()];
    await shoot(3000, { x: crops.x, y: crops.y, width: crops.width, height: told.y + told.height - crops.y });
  }
  await save(`readme-${lang}-${sample}.gif`);
}

/** The top of a browser window with the address in it: where to go, also in the picture. */
async function windowBar(browser, work) {
  const page = await (await browser.newContext({ viewport: { width: WIDTH, height: BAR }, deviceScaleFactor: FILM_SCALE })).newPage();
  const dot = '<i style="width:12px;height:12px;border-radius:50%;background:#b4b8bf"></i>';
  await page.setContent(
    `<body style="margin:0"><div style="box-sizing:border-box;height:${BAR}px;background:#dfe1e5;display:flex;align-items:center;` +
      `padding:0 18px;gap:9px">${dot.repeat(3)}<div style="margin:0 auto;transform:translateX(-31px);width:560px;height:28px;` +
      'border-radius:14px;background:#fff;color:#454a52;font:14px/28px system-ui;text-align:center">' +
      'chichoarea.github.io/PDF-diffcheck</div></div>',
  );
  const path = join(work, 'bar.png');
  await page.screenshot({ path });
  return path;
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const root = await mkdtemp(join(tmpdir(), 'readme-pictures-'));
try {
  await Promise.all(
    (languages.length > 0 ? languages : Object.keys(WORDS)).map(async (lang) => {
      const work = await mkdtemp(join(root, `${lang}-`));
      const made = readmeSamples(lang);
      const files = Object.fromEntries(
        Object.entries(WORDS[lang].files).map(([sample, names]) => [sample, names.map((name) => join(work, `${name}.pdf`))]),
      );
      await Promise.all(
        Object.entries(files).flatMap(([sample, [old, now]]) => [writeFile(old, made[`${sample}-old`]), writeFile(now, made[`${sample}-new`])]),
      );
      const bar = await windowBar(browser, work);
      const takes = {
        use: () => film(browser, lang, work, files, bar),
        draft: () => draft(browser, lang, work, files, bar),
        ...Object.fromEntries(Object.keys(DRAFTED).map((sample) => [sample, () => drafted(browser, lang, work, files, sample)])),
        stills: () => stills(browser, lang, work, files),
      };
      const wanted = asked.filter((name) => name in takes);
      await Promise.all((wanted.length > 0 ? wanted : Object.keys(takes)).map((name) => takes[name]()));
      console.log(`${lang}: done`);
    }),
  );
  if (key) await writeFile(ANSWERS, `${JSON.stringify(Object.fromEntries(Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
} finally {
  await browser.close();
  await rm(root, { recursive: true });
}
