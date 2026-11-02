// Сквозной сценарий на эмуляторах: node tests/e2e.mjs [baseUrl] [screenshotDir]
// Требует: firebase emulators:start --project demo-zhi и vite --mode emulator (порт 5180)
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://127.0.0.1:5180';
const SHOTS = process.argv[3] ?? '.';
const CODE = process.env.BOOTSTRAP_CODE ?? 'local-test-code';
const GOOD_TEXT =
  'ХАБАРЛАНДЫРУ\n\n20 қазан күні сағат 15:00-де мектептің мәжіліс залында бағалау құралдарын талқылауға арналған әдістемелік отырыс өтеді.\n\nОтырысты ұйымдастыруға әдістемелік бірлестік жетекшісі жауапты.\n\nАдам тексеруі міндетті.';
const NEW_PASSWORD = 'Mektep-2026!';

const log = (...a) => console.log('✓', ...a);
const fail = (msg) => {
  throw new Error(msg);
};

const browser = await chromium.launch();
const errors = [];

async function newPage(width = 1366) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  page.setDefaultTimeout(15000);
  return page;
}

const toastText = async (page) => (await page.locator('.toast').last().textContent({ timeout: 15000 }))?.trim();

async function login(page, email, password, fresh = true) {
  await page.goto(BASE + '/');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.getByRole('button', { name: 'Кіру', exact: true }).click();
  if (fresh) {
    // Временный пароль — сразу смена
    await page.waitForSelector('#current');
    await page.fill('#current', password);
    await page.fill('#next', NEW_PASSWORD);
    await page.fill('#repeat', NEW_PASSWORD);
    await page.getByRole('button', { name: 'Сақтау', exact: true }).click();
  }
  await page.waitForSelector('.sidebar');
}

async function addUser(page, name, email, role) {
  await page.goto(BASE + '/users');
  await page.getByRole('button', { name: 'Қызметкер қосу' }).click();
  await page.fill('#u-name', name);
  await page.fill('#u-email', email);
  await page.selectOption('#u-role', role);
  await page.getByRole('button', { name: 'Қосу', exact: true }).click();
  const password = (await page.locator('.temp-password-value').textContent()).trim();
  await page.keyboard.press('Escape');
  return password;
}

const status = (page) => page.locator('.editor-meta .pill').first().textContent();

// Чистые эмуляторы перед каждым прогоном (bootstrap одноразовый)
if (BASE.includes('localhost') || BASE.includes('127.0.0.1')) {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-zhi/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-zhi/accounts', { method: 'DELETE' });
}

try {
  // 1. Первый директор по коду
  const dir = await newPage();
  await dir.goto(BASE + '/setup');
  await dir.fill('#code', 'wrong');
  await dir.fill('#name', 'Директор Тест');
  await dir.fill('#email', 'director@test.kz');
  await dir.getByRole('button', { name: 'Директорды тіркеу' }).click();
  if (!(await dir.locator('.form-error').textContent()).includes('коды қате')) fail('wrong code accepted');
  await dir.fill('#code', CODE);
  await dir.getByRole('button', { name: 'Директорды тіркеу' }).click();
  const dirTemp = (await dir.locator('.temp-password-value').textContent()).trim();
  log('bootstrap director');
  await login(dir, 'director@test.kz', dirTemp);
  log('director logged in, password changed');
  await dir.screenshot({ path: `${SHOTS}/01-dashboard.png`, fullPage: true });

  // 2. Сотрудники
  const prepTemp = await addUser(dir, 'Мәтін Дайындаушы', 'prep@test.kz', 'preparer');
  const revTemp = await addUser(dir, 'Сарапшы Тексеруші', 'rev@test.kz', 'reviewer');
  await dir.screenshot({ path: `${SHOTS}/02-users.png`, fullPage: true });
  log('users created');

  // 3. Дайындаушы открывает учебный пример и переводит в проверку
  const prep = await newPage();
  await login(prep, 'prep@test.kz', prepTemp);
  await prep.goto(BASE + '/documents');
  await prep.getByRole('button', { name: 'Оқу мысалын ашу' }).click();
  await prep.waitForURL(/\/documents\/[\w-]+$/);
  const docUrl = prep.url();
  await prep.waitForSelector('#doc-text');
  await prep.screenshot({ path: `${SHOTS}/03-draft.png`, fullPage: true });
  await prep.getByRole('button', { name: 'Тексеруге өту' }).click();
  await prep.waitForFunction(() => document.querySelector('.editor-meta .pill')?.textContent === 'Тексерілуде');
  log('sample created, status → checking');

  // 4. Сарапшы: подсказки → журнал → исправление текста → F1–F6
  const rev = await newPage();
  await login(rev, 'rev@test.kz', revTemp);
  await rev.goto(docUrl + '?stage=filters');
  await rev.waitForSelector('.filter-card');
  const hints = await rev.locator('.hint-list li').allTextContents();
  console.log('  hints:', hints.length, hints.map((h) => h.slice(0, 60)));
  for (const needle of ['14:00', '21 қазан', '№ 999', 'міндетті', 'Мәжіліс залы']) {
    if (!hints.some((h) => h.includes(needle))) fail(`hint missing: ${needle}`);
  }
  if ((await rev.locator('mark.hl').count()) < 3) fail('highlights missing');
  await rev.screenshot({ path: `${SHOTS}/04-filters-hints.png`, fullPage: true });
  // По одной ошибке из каждого фильтра с подсказкой: F2 (время), F3, F4, F6
  for (const code of ['F2', 'F3', 'F4', 'F6']) {
    const card = rev.locator('.filter-card', { hasText: `${code} —` });
    const before = await rev.locator('.journal li').count();
    await card.getByRole('button', { name: /Журналға/ }).first().click();
    await rev.waitForFunction((n) => document.querySelectorAll('.journal li').length > n, before);
  }
  log('4 issues from hints');

  await rev.goto(docUrl + '?stage=fixes');
  await rev.waitForSelector('.issue-table');
  if (!(await rev.getByRole('button', { name: 'Тәуелсіз тексеруге жіберу' }).isDisabled())) fail('submit should be blocked');
  log('submit blocked while issues open');
  await rev.fill('#doc-text', GOOD_TEXT);
  await rev.getByRole('button', { name: 'Мәтінді сақтау' }).click();
  await rev.waitForFunction(() => document.querySelector('.journal li strong')?.textContent?.startsWith('Мәтін өзгертілді'));
  const rows = rev.locator('.issue-table tbody tr');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    await row.getByLabel('Түзету').fill('Брифке сай түзетілді / алынып тасталды');
    await row.getByLabel('Растау көзі').fill('Бастапқы бриф');
    await row.locator('input[type=checkbox]').check();
    await rev.waitForFunction((idx) => document.querySelectorAll('.issue-table tbody tr')[idx]?.querySelector('input[type=checkbox]')?.checked, i);
    await rev.waitForTimeout(300);
  }
  await rev.screenshot({ path: `${SHOTS}/05-fixes.png`, fullPage: true });
  log('issues resolved with sources');

  await rev.goto(docUrl + '?stage=filters');
  await rev.waitForSelector('.filter-card');
  if (await rev.locator('.hint-list li').count()) fail('good text still has hints: ' + (await rev.locator('.hint-list li').allTextContents()));
  for (const code of ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']) {
    const card = rev.locator('.filter-card', { hasText: `${code} —` });
    await card.getByText('Өтті', { exact: true }).click();
    await card.locator('textarea').fill(`${code}: брифпен салыстырылды, ақау жоқ`);
    await card.getByRole('button', { name: 'Белгілеу' }).click();
    await rev.waitForFunction((c) => [...document.querySelectorAll('.filter-card')].find((el) => el.textContent.includes(`${c} —`))?.classList.contains('filter-card-pass'), code);
  }
  await rev.screenshot({ path: `${SHOTS}/06-filters-passed.png`, fullPage: true });
  log('F1–F6 passed');

  await rev.goto(docUrl + '?stage=fixes');
  await rev.getByRole('button', { name: 'Тәуелсіз тексеруге жіберу' }).click();
  await rev.waitForFunction(() => document.querySelector('.editor-meta .pill')?.textContent === 'Тәуелсіз тексеруде');
  await rev.goto(docUrl + '?stage=decision');
  await rev.waitForSelector('.decision-box');
  if (!(await rev.locator('.decision-box').textContent()).includes('жасай алмайды')) fail('reviewer must not recheck own filters');
  log('submitted; reviewer cannot recheck own work');

  // 5. Директор: тәуелсіз тексеру → бекіту → хронометраж
  await dir.goto(docUrl + '?stage=decision');
  await dir.getByRole('button', { name: 'Қорытындыны тіркеу' }).click();
  await dir.waitForFunction(() => document.querySelector('.editor-meta .pill')?.textContent === 'Бекітуге жолданды');
  await dir.getByRole('button', { name: 'Бекітуге жолдау' }).click();
  await dir.waitForFunction(() => document.querySelector('.editor-meta .pill')?.textContent === 'Бекітілді');
  log('recheck + approved by director');
  await dir.goto(docUrl + '?stage=time');
  const mins = ['6', '2', '9', '5', '3'];
  const inputs = dir.locator('.time-grid input[type=number]');
  for (let i = 0; i < 5; i++) await inputs.nth(i).fill(mins[i]);
  await dir.getByRole('button', { name: 'Сақтау', exact: true }).click();
  await dir.waitForFunction(() => document.querySelector('.time-total')?.textContent?.includes('25'));
  await dir.screenshot({ path: `${SHOTS}/07-time.png`, fullPage: true });
  log('timing saved: 25 min');

  // 6. Протокол + DOCX
  await dir.goto(docUrl + '/protocol');
  await dir.waitForSelector('.protocol-sheet');
  const sheet = await dir.locator('.protocol-sheet').textContent();
  for (const needle of ['Q-001', 'Бекітуге жолдау', 'C 0; M 0; m 0', '25 мин', 'Бастапқы бриф']) if (!sheet.includes(needle)) fail(`protocol missing: ${needle}`);
  await dir.screenshot({ path: `${SHOTS}/08-protocol.png`, fullPage: true });
  const [download] = await Promise.all([dir.waitForEvent('download'), dir.getByRole('button', { name: 'Хаттама (DOCX)' }).click()]);
  log('protocol ok, DOCX:', download.suggestedFilename());

  // 7. ИИ: персональные данные в брифе блокируют отправку
  await prep.goto(BASE + '/documents');
  await prep.getByRole('button', { name: 'Жаңа құжат' }).click();
  await prep.fill('#title', 'Педагогикалық кеңес туралы хабарландыру');
  await prep.selectOption('#q', 'Q01');
  await prep.getByRole('button', { name: 'Құру' }).click();
  await prep.waitForURL(/\/documents\/[\w-]+$/);
  const doc2 = prep.url();
  await prep.locator('.check-row input').check();
  await prep.getByRole('button', { name: 'Сақтау', exact: true }).click();
  await prep.waitForFunction(() => document.querySelector('.step-done')?.textContent?.includes('Шектеу'));
  await prep.goto(doc2 + '?stage=brief');
  await prep.fill('#brief-purpose', 'Педагогтерге кеңес туралы хабарлау');
  await prep.fill('#brief-facts', '25 қараша\nСағат 14:30\nАкт залы\nЖауапты: Ахметов, тел. +7 701 123 45 67');
  await prep.getByRole('button', { name: 'Сақтау', exact: true }).click();
  await prep.waitForSelector('.toast-success, .toast');
  await prep.waitForFunction(() => document.querySelector('.journal li strong')?.textContent === 'Бриф сақталды');
  await prep.goto(doc2 + '?stage=draft');
  await prep.getByRole('button', { name: /ЖИ жобасын алу/ }).click();
  await prep.waitForSelector('.notice-danger');
  if (!(await prep.locator('.notice-danger').textContent()).includes('телефон')) fail('server PII block not shown');
  await prep.screenshot({ path: `${SHOTS}/09-pii-block.png`, fullPage: true });
  log('PII in brief → AI refused by server');

  // Убираем телефон → остаётся фамилия (предупреждение) → подтверждение → вызов ИИ
  await prep.goto(doc2 + '?stage=brief');
  await prep.fill('#brief-facts', '25 қараша\nСағат 14:30\nАкт залы\nЖауапты: директордың оқу ісі жөніндегі орынбасары');
  const briefEvents = await prep.locator('.journal li').count();
  await prep.getByRole('button', { name: 'Сақтау', exact: true }).click();
  await prep.waitForFunction((n) => document.querySelectorAll('.journal li').length > n, briefEvents);
  await prep.goto(doc2 + '?stage=draft');
  await prep.getByRole('button', { name: /ЖИ жобасын алу/ }).click();
  const aiToast = await toastText(prep);
  console.log('  AI result toast:', aiToast);
  await prep.screenshot({ path: `${SHOTS}/10-ai.png`, fullPage: true });

  // 8. Нәтижелер и телефонная ширина
  await dir.goto(BASE + '/results');
  await dir.waitForSelector('.forecast');
  await dir.screenshot({ path: `${SHOTS}/11-results.png`, fullPage: true });
  const mobile = await newPage(390);
  await login(mobile, 'director@test.kz', NEW_PASSWORD, false);
  for (const [path, name] of [['/', 'm-home'], [new URL(docUrl).pathname + '?stage=filters', 'm-filters'], ['/results', 'm-results']]) {
    await mobile.goto(BASE + path);
    await mobile.waitForTimeout(800);
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) fail(`horizontal scroll on ${path}: ${overflow}px`);
    await mobile.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  }
  log('mobile 390px: no horizontal scroll');

  if (errors.length) {
    console.log('Browser errors:\n' + errors.join('\n'));
  }
  console.log('\nE2E PASSED');
} catch (err) {
  console.error('\nE2E FAILED:', err.message);
  if (errors.length) console.log('Browser errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
