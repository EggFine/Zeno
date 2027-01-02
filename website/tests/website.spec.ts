import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const site = 'https://zeno.eggfine.com';
const repo = 'https://github.com/EggFine/Zeno';
const latest = `${repo}/releases/latest/download`;
const primaryCommand = `curl -fsSL ${site}/install.sh | bash -s -- --primary`;
const background = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
const white = 'rgb(255, 255, 255)', black = 'rgb(15, 16, 17)';

test('English and Chinese routes keep correct links, language and metadata', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await expect(page.locator('h1')).toHaveText('Your day, handled.');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}/`);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/icon.png');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${site}/og.png`);
  for (const file of ['icon.png', 'og.png', 'signature.png', 'signature-dark.png']) expect((await page.request.get(`/${file}`)).ok()).toBe(true);
  await expect(page.getByRole('link', { name: 'Download the IPA for iPhone' })).toHaveAttribute('href', `${latest}/zeno-ios-unsigned.ipa`);
  await expect(page.getByRole('link', { name: 'Download the APK for Android' })).toHaveAttribute('href', `${latest}/zeno-android.apk`);
  await expect(page.locator('#desktop-download')).toHaveAttribute('href', /zeno-(macos-arm64\.zip|windows-x86_64-setup\.exe|linux-x86_64\.tar\.gz)$/);
  await expect(page.locator('.get-app-note a')).toHaveCount(2); // the two systems the button does not name
  await expect(page.getByRole('link', { name: 'Native Shell' })).toHaveAttribute('href', 'https://nsh.dev');
  // Zeno is on no app store, and the page loads nothing from anyone else.
  await expect(page.getByRole('link', { name: /App Store/ })).toHaveCount(0);
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter(entry => new URL(entry.name).origin !== location.origin).length)).toBe(0);

  await page.getByRole('link', { name: '切换到简体中文' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('h1')).toHaveText('你的一天， 交给它们');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}/zh-CN/`);
  await expect(page.locator('#command-first-0')).toHaveText(primaryCommand);
  await page.getByRole('link', { name: 'Switch to English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(errors).toEqual([]);
});

test('published installers are the repository installers', async ({ page }) => {
  for (const file of ['install.sh', 'install.ps1', 'install-client.sh', 'install-client.ps1']) {
    const response = await page.request.get(`/${file}`);
    expect(response.ok()).toBe(true);
    const body = await response.text();
    expect(body).toBe(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
    // GitHub Pages serves .ps1 without a charset, so Windows PowerShell would misread other bytes.
    if (file.endsWith('.ps1')) expect(body).toMatch(/^[\x00-\x7f]*$/);
  }
});

test('every page links to the source and names its license', async ({ page }) => {
  for (const route of ['./', './zh-CN/', './docs/', './zh-CN/docs/', './privacy/', './donate/', './zh-CN/donate/']) {
    await page.goto(route);
    const footer = page.locator('footer');
    await expect(footer).toContainText('© 2026 EggFine');
    await expect(footer.getByRole('link', { name: /Source|源码/ })).toHaveAttribute('href', repo);
    await expect(footer.getByRole('link', { name: 'AGPL-3.0' })).toHaveAttribute('href', `${repo}/blob/main/LICENSE`);
    await expect(footer.getByRole('link', { name: /Privacy|隐私/ })).toHaveAttribute('href', '/privacy/');
  }
  expect(readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
});

test('links into the repository point at files that exist', async ({ page }) => {
  for (const route of ['./', './zh-CN/', './docs/', './zh-CN/docs/']) {
    await page.goto(route);
    const paths = await page.locator(`a[href^="${repo}/blob/main/"], a[href^="${repo}/tree/main/"]`).evaluateAll(links => links.map(link => (link as HTMLAnchorElement).pathname.split('/main/')[1]!));
    expect(paths.length).toBeGreaterThan(route.endsWith('docs/') ? 1 : 5);
    for (const path of paths) expect(existsSync(new URL(`../../${path}`, import.meta.url)), path).toBe(true);
  }
});

test('the theme follows the system until it is chosen, and again once the choice matches it', async ({ page }) => {
  const toggle = () => page.getByRole('button', { name: /Dark mode|深色模式/ });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  expect(await background(page)).toBe(white);
  await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => background(page)).toBe(black);
  await expect(toggle()).toHaveAttribute('aria-pressed', 'true');
  await toggle().click();
  await expect.poll(() => background(page)).toBe(white);
  await page.reload();
  expect(await background(page)).toBe(white);
  await page.getByRole('link', { name: '切换到简体中文' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  expect(await background(page)).toBe(white);
  await toggle().click();
  await expect.poll(() => background(page)).toBe(black);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => background(page)).toBe(white);
});

test('without scripts the page follows the system and shows the first command', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: 'dark', baseURL: 'http://127.0.0.1:4327/' });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.locator('html')).toHaveCSS('background-color', black);
  await expect(page.locator('#command-first-0')).toBeVisible();
  await context.close();
});

test('tabs switch with mouse and keyboard and copy the chosen command', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const panel = page.getByRole('tabpanel');
  const copied = async (id: string) => { await page.locator(`[data-copy="${id}"]`).click(); return page.evaluate(() => navigator.clipboard.readText()); };
  await expect(tab('First machine')).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveCount(1);
  expect(await copied('command-first-0')).toBe(primaryCommand);
  await tab('First machine').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('One-click deploy')).toBeFocused();
  await expect(panel.getByRole('link', { name: 'Deploy to Cloudflare' })).toHaveAttribute('href', `https://deploy.workers.cloudflare.com/?url=${repo}/tree/main/deploy/cloudflare`);
  expect(await copied('command-cloudflare-0')).toBe(`${primaryCommand} https://zeno.<you>.workers.dev --token <HUB_TOKEN>`);
  await tab('More machines').click();
  await expect(panel).toHaveAttribute('id', 'panel-more');
  expect(await copied('command-more-1')).toBe(`irm ${site}/install.ps1 | iex`);
  await expect(page.getByRole('status')).toHaveText('Copied');
  await tab('More machines').focus();
  await page.keyboard.press('End');
  await expect(tab('Client app')).toBeFocused();
  await expect(panel.getByRole('link', { name: /Android/ })).toHaveAttribute('href', `${latest}/zeno-android.apk`);
  await expect(panel.getByRole('link', { name: /iOS/ })).toHaveAttribute('href', `${latest}/zeno-ios-unsigned.ipa`);
  expect(await copied('command-client-0')).toBe(`curl -fsSL ${site}/install-client.sh | bash`);
  await tab('Client app').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('First machine')).toBeFocused();
});

for (const [width, height] of [[360, 640], [1440, 900]]) {
  test(`installation follows hero in first viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const route of ['./', './zh-CN/']) {
      await page.goto(route);
      expect(await page.locator('.hero').evaluate(element => element.nextElementSibling?.id)).toBe('install');
      const bounds = await page.locator('#command-first-0').boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height);
    }
  });
}

for (const width of [320, 360, 768, 1440]) {
  test(`layout fits ${width}px and reduced motion retains content`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const route of ['./', './zh-CN/', './docs/', './zh-CN/docs/', './privacy/', './donate/', './zh-CN/donate/']) {
      await page.goto(route);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(page.locator('h1')).toBeVisible();
    }
  });
}

test('the app is drawn as its Today page, in the language of the page', async ({ page }) => {
  for (const [route, today, question, running] of [['./', 'Today', 'Publish this week’s release?', 'In progress'], ['./zh-CN/', '今天', '发布本周的版本吗？', '正在做']] as const) {
    await page.goto(route);
    const app = page.locator('.app-window');
    await expect(app.locator('.rail-item')).toHaveCount(6);
    await expect(app.locator('.rail-item.selected span')).toHaveText(today);
    await expect(app.locator('.decision-question')).toHaveText(question);
    await expect(app.locator('.decision li.chosen')).toHaveCount(1);
    await expect(app.locator('.app-group').first()).toHaveText(running);
    await expect(page.locator('.panels article')).toHaveCount(6);
    expect(await page.locator('main').innerText()).not.toContain('\u00b7'); // Zeno's copy has no middle dots
  }
});

test('the donation page has both codes and the ID, in both languages', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const [route, title, save, copy, first] of [['./donate/', 'Support Zeno', 'Save the code', 'Copy ID', 'USDT'], ['./zh-CN/donate/', '捐赠支持', '保存收款码', '复制币安 ID', '微信支付']] as const) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}/${route.slice(2)}`);
    for (const picture of await page.locator('.way img').all()) expect(await picture.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalHeight))).toBe(1024);
    const saves = page.getByRole('link', { name: save });
    await expect(saves).toHaveCount(2);
    for (const link of await saves.all()) expect((await page.request.get((await link.getAttribute('href'))!)).ok()).toBe(true);
    // what people can pay with where they are comes first
    const names = await page.locator('.way').evaluateAll(ways => ways.toSorted((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(way => way.querySelector('h2')!.textContent));
    expect(names[0]).toBe(first);
    await page.getByRole('button', { name: copy }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.locator('#binance-id').textContent());
    await expect(page.getByRole('status')).toHaveText(/Copied|已复制/);
    await expect(page.getByRole('button', { name: copy })).toBeVisible(); // its own words are back
    expect(await page.locator('main').innerText()).not.toContain('\u00b7');
  }
  // the language link stays on the page, and every page leads here
  await page.getByRole('link', { name: 'Switch to English' }).click();
  await expect(page).toHaveURL(/\/donate\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  for (const [route, name, href] of [['./', 'Donate', '/donate/'], ['./zh-CN/', '捐赠', '/zh-CN/donate/'], ['./privacy/', 'Donate', '/donate/']] as const) {
    await page.goto(route);
    await expect(page.locator('footer').getByRole('link', { name })).toHaveAttribute('href', href);
  }
});

test('each bar is half the one before, and the last is still there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  const heights = await page.locator('.halves i').evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().height));
  expect(heights).toHaveLength(9);
  for (let i = 1; i < 8; i++) expect(heights[i]! / heights[i - 1]!).toBeCloseTo(0.5, 1);
  expect(heights[8]!).toBeGreaterThan(1);
});

test('keyboard reaches skip link and download buttons', async ({ page }) => {
  await page.goto('./');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('#desktop-download')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Download the IPA for iPhone' })).toBeFocused();
});

for (const [device, userAgent, store] of [['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 'ios'], ['Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36', 'android']]) {
  test(`${device} hides the desktop download and leads with its own`, async ({ browser }) => {
    const context = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, baseURL: 'http://127.0.0.1:4327/' });
    const page = await context.newPage();
    await page.goto('./');
    await expect(page.locator('#desktop-download')).toBeHidden();
    await expect(page.locator(`#${store}-download`)).toHaveClass(/primary/);
    await context.close();
  });
}

test('Chinese headings have no trailing full stop', async ({ page }) => {
  for (const route of ['./zh-CN/', './zh-CN/docs/']) {
    await page.goto(route);
    for (const text of await page.locator('h1, h2, h3').allTextContents()) expect(text.trim()).not.toMatch(/。/);
  }
});

const english = { name: 'Switch to English' }, chinese = { name: '切换到简体中文' };
/** A visitor whose browser asks for these languages, in this order; `storage: false` refuses to store anything. */
async function visitor(browser: import('@playwright/test').Browser, languages: string[], storage = true) {
  const context = await browser.newContext({ locale: languages[0]!, baseURL: 'http://127.0.0.1:4327/' });
  await context.addInitScript(({ languages, storage }) => {
    Object.defineProperty(navigator, 'languages', { get: () => languages });
    if (!storage) Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('denied', 'SecurityError'); } });
  }, { languages, storage });
  return context;
}

test('the page opens in the language of the browser', async ({ browser }) => {
  for (const [languages, lang] of [[['zh-CN', 'en'], 'zh-CN'], [['zh-TW'], 'zh-CN'], [['ja', 'zh-Hans-CN', 'en'], 'zh-CN'], [['en-US', 'zh-CN'], 'en'], [['de-DE'], 'en']] as const) {
    const context = await visitor(browser, [...languages]);
    const page = await context.newPage();
    for (const path of ['', 'docs/', 'donate/']) {
      await page.goto(`./${path}?from=test#main`);
      await expect(page, languages.join()).toHaveURL(`http://127.0.0.1:4327/${lang === 'en' ? '' : 'zh-CN/'}${path}?from=test#main`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
    }
    await context.close();
  }
  // an address that names its language, and a page that has only one, stay as they are
  const context = await visitor(browser, ['en-US']);
  const page = await context.newPage();
  await page.goto('./zh-CN/docs/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await context.close();
  const reader = await visitor(browser, ['zh-CN']);
  const privacy = await reader.newPage();
  await privacy.goto('./privacy/');
  await expect(privacy).toHaveURL(/\/privacy\/$/);
  await reader.close();
});

test('a language picked by hand wins over the browser, and is remembered', async ({ browser }) => {
  for (const [languages, link, lang] of [[['zh-CN'], english, 'en'], [['en-US'], chinese, 'zh-CN']] as const) {
    const context = await visitor(browser, [...languages]);
    const page = await context.newPage();
    await page.goto('./');
    await page.getByRole('link', link).click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const path of ['./', './docs/']) {
      const later = await context.newPage(); // no page before it: only what was stored can tell
      await later.goto(path);
      await expect(later.locator('html')).toHaveAttribute('lang', lang);
    }
    await context.close();
  }
});

test('English can be reached where nothing can be stored', async ({ browser }) => {
  const context = await visitor(browser, ['zh-CN'], false);
  const page = await context.newPage();
  for (const path of ['', 'docs/']) {
    await page.goto(`./${path}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.getByRole('link', english).click();
    await expect(page).toHaveURL(`http://127.0.0.1:4327/${path}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.locator('footer').getByRole('link', { name: 'Donate' }).click(); // and read on in
    await expect(page).toHaveURL(/4327\/donate\/$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  }
  await page.goto('./privacy/'); // in English only, so leaving it says nothing about the reader
  await page.locator('header .brand').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await context.close();
});

test('the language link keeps the section, works in a new tab, and Back leaves the site', async ({ browser }) => {
  const context = await visitor(browser, ['zh-CN']);
  const page = await context.newPage();
  await page.goto('./robots.txt');
  await page.goto('./docs/');
  await expect(page).toHaveURL(/\/zh-CN\/docs\/$/);
  await page.goBack(); // the English address is not in the history, or Back would only lead to Chinese again
  await expect(page).toHaveURL(/robots\.txt$/);
  await page.goto('./zh-CN/docs/#updates');
  const opened = context.waitForEvent('page');
  await page.getByRole('link', english).click({ button: 'middle' }); // no click event, so only the new page can tell
  const tab = await opened;
  await expect(tab.locator('html')).toHaveAttribute('lang', 'en');
  const later = await context.newPage();
  await later.goto('./');
  await expect(later.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('link', english).click();
  await expect(page).toHaveURL(/4327\/docs\/#updates$/);
  await context.close();
});

for (const width of [320, 390, 1440]) {
  test(`GitHub and the docs are in the header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['./', './zh-CN/', './docs/', './zh-CN/docs/', './zh-CN/donate/', './privacy/']) {
      await page.goto(route);
      const header = page.locator('header');
      const github = header.getByRole('link', { name: 'GitHub' }), docs = header.getByRole('link', { name: /^(Docs|文档)$/ });
      await expect(github).toHaveAttribute('href', repo);
      await expect(docs).toHaveAttribute('href', route.includes('zh-CN') ? '/zh-CN/docs/' : '/docs/');
      const boxes = [];
      for (const item of await header.locator('a:visible, button:visible').all()) boxes.push((await item.boundingBox())!);
      for (const box of boxes) { expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width); }
      for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width); // side by side
      for (const link of [github, docs]) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
  });
}

test('the docs have the same sections and commands in both languages, and copy what they show', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const seen: { ids: string[]; commands: string[]; links: string[] }[] = [];
  for (const [route, title] of [['./docs/', 'Deploy Zeno'], ['./zh-CN/docs/', '部署 Zeno']] as const) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}/${route.slice(2)}`);
    const ids = await page.locator('article h2').evaluateAll(headings => headings.map(heading => heading.id));
    for (const list of ['.docs-toc', '.docs-contents']) {
      expect(await page.locator(`${list} a`).evaluateAll(links => links.map(link => link.getAttribute('href')!.slice(1)))).toEqual(ids);
      expect(await page.locator(`${list} a`).allTextContents()).toEqual(await page.locator('article h2').allTextContents());
    }
    const commands: string[] = [];
    for (const button of await page.locator('[data-copy]').all()) {
      const text = await page.locator(`#${await button.getAttribute('data-copy')}`).textContent();
      await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
      commands.push(text!.replace('<你的子域>', '<you>'));
    }
    const links = await page.locator('article a[href^="https://"]').evaluateAll(all => all.map(link => (link as HTMLAnchorElement).href.split('#')[0]!.replace('/blob/main/docs/README.zh.md', '')));
    seen.push({ ids, commands, links });
    expect(await page.locator('main').innerText()).not.toContain('\u00b7');
  }
  expect(seen[1]).toEqual(seen[0]);
  expect(seen[0]!.commands).toContain(primaryCommand);
  expect(seen[0]!.commands).toContain(`${primaryCommand} https://zeno.<you>.workers.dev --token <HUB_TOKEN>`);
});

test('on a phone the list of sections folds, and closes once one is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./docs/');
  await expect(page.locator('.docs-toc')).toBeHidden();
  const contents = page.locator('.docs-contents');
  await contents.locator('summary').click();
  await contents.getByRole('link', { name: 'Updates' }).click();
  await expect(contents).not.toHaveAttribute('open', '');
  await expect(page.locator('#updates')).toBeInViewport();
});
