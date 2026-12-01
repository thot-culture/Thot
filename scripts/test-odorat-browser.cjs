/* Recette de l’article sur l’odorat. Playwright et axe-core sont fournis par l’audit. */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdirSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const { waitForPreview } = require('./local-preview.cjs');

const root = resolve(__dirname, '..');
const base = process.env.THOT_PREVIEW || 'http://127.0.0.1:8873/Thot/';
const slug = 'comment-fonctionne-odorat';
const url = base + 'articles/' + slug + '.html';
const widths = [[320, 640], [360, 800], [390, 844], [768, 1024], [1280, 800], [1920, 1080]];
const output = process.env.THOT_OUTPUT_DIR;
const profiles = {
  A: [.95, .15, .65, .25, .08, .45],
  B: [.10, .75, .26, .95, .60, .12],
  C: [.80, .60, .12, .15, .95, .30],
};
const answers = new Map([
  ['La sensation sucrée du sucre.', 'Goût'],
  ['L’arôme caractéristique du café.', 'Odorat'],
  ['La sensation de fraîcheur du menthol dans le nez.', 'Système trigéminal'],
  ['La saveur salée du sel.', 'Goût'],
  ['La sensation de brûlure du piment dans la bouche.', 'Système trigéminal'],
  ['L’arôme de fraise pendant la mastication.', 'Odorat'],
]);

async function checkImages(page) {
  const images = page.locator('#texte-article figure img, .odorat-couverture img');
  assert.equal(await images.count(), 5);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    assert.ok(await image.evaluate(el => el.decode().then(() => el.naturalWidth > 0)));
    assert.ok(await image.getAttribute('alt'));
    assert.ok(await image.getAttribute('width'));
    assert.ok(await image.getAttribute('height'));
  }
}

async function checkLayout(page) {
  const issues = await page.evaluate(() => {
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth) problems.push('débordement horizontal');
    const buttons = [...document.querySelectorAll('.odorat-points button')].map(button => button.getBoundingClientRect());
    for (const [i, a] of buttons.entries()) {
      if (a.width < 44 || a.height < 44) problems.push('cible tactile insuffisante : ' + (i + 1));
      for (const [j, b] of buttons.entries()) {
        if (j <= i || Math.hypot((a.left - b.left) / a.width, (a.top - b.top) / a.height) >= 1) continue;
        problems.push('recouvrement de cibles : ' + (i + 1) + ', ' + (j + 1));
      }
    }
    return problems;
  });
  assert.deepEqual(issues, []);
}

async function audit(page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const result = await page.evaluate(() => window.axe.run({
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
  assert.deepEqual(result.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]), []);
}

async function viewportChecks(browser) {
  for (const [width, height] of widths) {
    for (const colorScheme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width, height }, colorScheme });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.url().startsWith(base) && response.status() >= 400) errors.push(response.url());
      });
      await page.goto(url);
      assert.equal(await page.locator('h1').count(), 1);
      const outline = page.locator('.sommaire-details');
      assert.equal(await outline.getAttribute('open') !== null, width > 850);
      await checkLayout(page);
      if (width === 390 || width === 1280) {
        await audit(page);
        await checkImages(page);
        if (output && (colorScheme === 'light' || width === 390)) {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          await page.screenshot({ path: resolve(output, `odorat-${width}-${colorScheme}.png`) });
          if (width === 390) {
            await page.locator('section[data-odorat-carte] .odorat-planche').scrollIntoViewIfNeeded();
            await page.screenshot({ path: resolve(output, `odorat-carte-${colorScheme}.png`) });
          }
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
  console.log('PASS : six tailles, clair et sombre, cibles tactiles, médias, axe sur mobile et ordinateur.');
}

async function documents(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await page.goto(url);
  const menu = page.locator('#mobile-menu-button');
  await menu.focus();
  await page.keyboard.press('Enter');
  assert.equal(await menu.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.ok(await menu.evaluate(el => document.activeElement === el));
  assert.ok(await page.locator('header .retour').evaluate(link => {
    const header = link.closest('header');
    const ready = link.getBoundingClientRect().top;
    header.removeAttribute('data-menu-ready');
    const before = link.getBoundingClientRect().top;
    header.setAttribute('data-menu-ready', '');
    return Math.abs(before - ready) <= 1;
  }));
  const summary = page.locator('.sommaire-details summary');
  await summary.focus();
  assert.ok(await summary.evaluate(el => getComputedStyle(el).outlineWidth === '3px'));
  await page.keyboard.press('Enter');
  const second = page.locator('.sommaire-details a[href="#detection"]');
  assert.equal(await page.locator('.sommaire-details a').count(), 7);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await second.focus();
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#detection');
  assert.ok(await page.locator('#detection').evaluate(el => el === document.activeElement && Math.abs(el.getBoundingClientRect().top) < 70));
  assert.equal(await page.locator('.sommaire-details').getAttribute('open'), null);

  const references = await page.locator('.sources li').evaluateAll(nodes => nodes.map(node => [node.id, node.querySelector('a').href]));
  assert.equal(references.length, 14);
  for (const [index, [id, link]] of references.entries()) {
    assert.equal(id, 'ref' + (index + 1));
    assert.match(link, /^https:\/\//);
    const citation = page.locator(`#texte-article a[href="#${id}"]`).first();
    assert.equal(await citation.innerText(), '[' + (index + 1) + ']');
    await citation.click();
    assert.equal(new URL(page.url()).hash, '#' + id);
  }
  const canonical = 'https://thot-culture.github.io/Thot/articles/' + slug + '.html';
  const date = '2026-12-01';
  assert.equal(await page.locator('meta[name=robots], meta[name=googlebot]').count(), 0);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), canonical);
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), canonical);
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  assert.equal(data['@type'], 'Article');
  assert.equal(data.datePublished, date);
  assert.equal(data.dateModified, date);
  assert.equal(data.mainEntityOfPage, canonical);
  assert.notEqual(data.creativeWorkStatus, 'Draft');
  assert.equal(await page.locator('.entete .meta time').getAttribute('datetime'), date);
  const sitemap = await page.request.get(base + 'sitemap.xml');
  assert.ok(sitemap.ok());
  assert.ok((await sitemap.text()).includes('<loc>' + canonical + '</loc><lastmod>' + date + '</lastmod>'));

  await page.setViewportSize({ width: 640, height: 640 });
  await page.addStyleTag({ content: 'html { zoom: 2; }' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await page.addStyleTag({ content: 'html { zoom: 1; font-size: 200%; }' });
  await page.locator('#odorat-concentration').fill('90');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    const overlaps = await page.locator('.odorat-profil').evaluateAll(charts => charts.some(chart => {
      const values = [...chart.querySelectorAll('.odorat-valeur')].map(node => node.getBoundingClientRect());
      return values.some((value, i) => i > 0 && value.top === values[i - 1].top && value.left < values[i - 1].right);
    }));
    assert.ok(!overlaps, 'Les valeurs restent lisibles avec le texte agrandi à ' + width + ' px.');
  }
  await page.close();

  const noJs = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await noJs.goto(url);
  assert.equal(await noJs.locator('.sommaire-details a:visible').count(), 7);
  const fallback = noJs.locator('[data-odorat-profils] noscript details');
  await fallback.locator('summary').click();
  assert.match(await fallback.locator('p').innerText(), /C correspond/);
  const questions = noJs.locator('[data-sens-questions] details');
  assert.equal(await questions.count(), 6);
  await questions.first().locator('summary').click();
  assert.match(await questions.first().locator('p').innerText(), /Goût/);
  assert.equal(await noJs.locator('[data-carte-texte-integral] li:visible').count(), 10);
  assert.equal(await noJs.locator('[data-jeu-interface]:visible').count(), 0);
  await noJs.close();

  const slow = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await slow.route('**/puissance-sommaire.js?*', async route => {
    await delayed;
    await route.continue();
  });
  const loading = slow.goto(url);
  try {
    const text = slow.locator('#texte-article');
    await text.waitFor({ state: 'attached' });
    const top = () => text.evaluate(el => el.getBoundingClientRect().top + scrollY);
    const before = await top();
    assert.equal(await slow.locator('.sommaire-details').getAttribute('open'), null);
    release();
    await loading;
    assert.ok(Math.abs(await top() - before) <= 1, 'Le sommaire ne déplace pas le texte à l’initialisation.');
  } finally {
    release();
    await loading;
    await slow.close();
  }
  console.log('PASS : navigation et sommaire clavier, stabilité du sommaire, 14 ancres, zoom et texte à 200 %, alternatives sans JavaScript.');
}

async function games(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(url);
  const orders = { profils: new Set(), sens: new Set() };
  for (const mode of ['profils', 'sens']) {
    const game = page.locator('[data-odorat-' + mode + ']');
    const result = game.locator('[role=status]');
    const range = game.locator('input');
    const question = game.locator('[data-jeu-question]');
    const next = game.locator('[data-jeu-suite]');
    const buttons = game.locator('[data-jeu-choix] button');
    for (const score of [6, 0, 3]) {
      const rounds = [];
      for (let round = 0; round < 6; round++) {
        assert.match(await game.locator('[data-jeu-position]').innerText(), new RegExp((round + 1) + ' sur 6'));
        assert.ok(await next.isDisabled());
        let answer;
        if (mode === 'profils') {
          const concentration = [20, 100, 30, 50, 70, 90][round];
          if (round < 2) {
            await range.focus();
            await page.keyboard.press(round === 0 ? 'Home' : 'End');
          } else {
            await range.fill(String(concentration));
          }
          assert.equal(await range.inputValue(), String(concentration));
          assert.equal(await range.getAttribute('aria-valuetext'), concentration + ' %');
          const values = name => game.locator(`[data-profil="${name}"] .odorat-valeur`).allTextContents();
          const unknown = await values('inconnu');
          for (const [name, strengths] of Object.entries(profiles)) {
            const reference = await values(name);
            const expected = strengths.map(s => Number((100 * s * (concentration / 100) ** (2 - s)).toFixed(1)));
            assert.deepEqual(reference.map(v => Number(v.replace(',', '.'))), expected);
            assert.ok(expected.every(value => value >= 0 && value <= 100));
            if (reference.join() === unknown.join()) answer = name;
          }
          rounds.push(answer);
        } else {
          const text = await question.innerText();
          answer = answers.get(text);
          rounds.push(text);
        }
        assert.ok(answer);
        const order = await buttons.allTextContents();
        orders[mode].add(order.join('|'));
        const correct = round < score;
        const chosen = correct ? answer : order.find(value => value !== answer);
        const option = game.getByRole('button', { name: chosen, exact: true });
        if (round === 1) {
          await option.focus();
          await page.keyboard.press('Space');
        } else {
          await option.tap();
        }
        const feedback = await result.innerText();
        assert.match(feedback, correct ? /^Bonne réponse\./ : /^Réponse incorrecte\./);
        if (mode === 'profils') {
          assert.match(feedback, new RegExp('À ' + await range.inputValue() + ' % de concentration, R[1-6] répond à'));
          await range.fill('60');
        }
        if (mode === 'sens') assert.equal(await game.locator('progress').getAttribute('value'), String(round + 1));
        await buttons.evaluateAll(nodes => nodes.forEach(button => button.click()));
        assert.equal(await result.innerText(), feedback);
        assert.ok(await buttons.evaluateAll(nodes => nodes.every(node => node.getAttribute('aria-disabled') === 'true')));
        await next.tap();
      }
      if (mode === 'profils') {
        assert.deepEqual(rounds.sort(), ['A', 'A', 'B', 'B', 'C', 'C']);
      } else {
        assert.equal(new Set(rounds).size, answers.size);
      }
      assert.equal(await result.innerText(), 'Score final : ' + score + ' sur 6.');
      await game.getByRole('button', { name: 'Rejouer' }).tap();
      assert.equal(await result.innerText(), '');
      if (mode === 'profils') assert.equal(await range.inputValue(), '60');
      if (mode === 'sens') assert.equal(await game.locator('progress').getAttribute('value'), '0');
      assert.ok(await question.evaluate(el => el === document.activeElement));
    }
  }
  assert.ok(orders.profils.size > 1 && orders.sens.size > 1, 'Les propositions sont mélangées dans les deux jeux.');
  await page.close();
  console.log('PASS : deux jeux en tout juste, tout faux et mixte, rapidité, mélange, concentration, score, clavier et tactile.');
}

async function map(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  await page.clock.install();
  await page.goto(url);
  const map = page.locator('[data-odorat-carte]');
  const pins = map.locator('[data-point]');
  const heading = map.locator('[data-carte-titre]');
  const command = name => map.locator('[data-carte-action="' + name + '"]');
  for (let index = 0; index < 10; index++) {
    const point = pins.nth(index);
    if (index === 3) {
      await point.focus();
      await page.keyboard.press('Enter');
    } else {
      await point.tap();
    }
    assert.equal(await point.getAttribute('aria-pressed'), 'true');
    assert.match(await heading.innerText(), new RegExp('^' + (index + 1) + '\\. '));
    assert.equal(await map.locator('[data-repere].is-selected').count(), 1);
  }
  assert.deepEqual(await map.locator('[data-segment].is-selected').evaluateAll(nodes => nodes.map(n => n.dataset.segment)), ['1']);
  await map.locator('[data-repere="8"] circle').tap();
  assert.match(await heading.innerText(), /^8\./);
  await command('suivre').tap();
  assert.match(await heading.innerText(), /^1\./);
  await page.clock.runFor(6600);
  assert.match(await heading.innerText(), /^2\./);
  await command('pause').tap();
  await page.clock.runFor(7000);
  assert.match(await heading.innerText(), /^2\./);
  assert.ok(await command('pause').isDisabled());
  await command('suivre').tap();
  await page.clock.runFor(6600);
  assert.match(await heading.innerText(), /^3\./);
  assert.deepEqual(await map.locator('[data-segment].is-selected').evaluateAll(nodes => nodes.map(n => n.dataset.segment)), ['0', '1']);
  await command('suivant').tap();
  assert.match(await heading.innerText(), /^4\./);
  assert.deepEqual(await map.locator('[data-segment].is-selected').evaluateAll(nodes => nodes.map(n => n.dataset.segment)), ['2']);
  await command('suivant').tap();
  await command('suivant').tap();
  assert.match(await heading.innerText(), /^6–9\./);
  assert.equal(await pins.and(map.locator('[aria-pressed=true]')).count(), 4);
  await command('precedent').tap();
  assert.match(await heading.innerText(), /^5\./);
  await command('libre').tap();
  assert.equal(await command('libre').getAttribute('aria-pressed'), 'true');
  await command('reset').tap();
  assert.match(await heading.innerText(), /^1\./);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await command('suivre').tap();
  await page.clock.runFor(20000);
  assert.match(await heading.innerText(), /^1\./);
  assert.ok(await command('pause').isDisabled());
  await command('suivant').tap();
  assert.match(await heading.innerText(), /^2\./);
  await page.close();
  console.log('PASS : 10 points, trajets chimiques/nerveux, branches, précédent/suivant, pause, reprise, mode libre, réinitialisation et réduction des mouvements.');
}

async function library(browser) {
  const page = await browser.newPage();
  await page.goto(base);
  assert.equal(await page.locator('a[href*="' + slug + '"]').count(), 0);
  await page.goto(base + 'bibliotheque.html');
  const search = page.locator('#article-search');
  const card = page.locator('.article-card').filter({ hasText: 'Comment fonctionne notre odorat' });
  assert.equal(await card.locator('time').getAttribute('datetime'), '2026-12-01');
  assert.match(await card.innerText(), /9 min de lecture/);
  await page.locator('[data-filter="sciences"]').click();
  await search.fill('anosmie');
  await page.waitForFunction(() => document.querySelectorAll('.article-card:not([hidden])').length === 1);
  assert.ok(await card.isVisible());
  await card.locator('a').click();
  assert.equal(page.url(), url);
  await page.close();
  const reading = JSON.parse(readFileSync(resolve(root, 'assets/reading-times.json'))).articles[slug];
  assert.deepEqual(reading, { words: 1725, minutes: 9 });
  console.log('PASS : carte Sciences, recherche, durée et date de publication.');
}

(async () => {
  const server = process.env.THOT_PREVIEW ? null : spawn(process.env.PYTHON || 'python',
    ['scripts/preview.py', '--port', new URL(base).port], { cwd: root, stdio: 'ignore' });
  try {
    await waitForPreview(server || {}, base, { root });
    if (output) mkdirSync(output, { recursive: true });
    const executablePath = process.env.CHROMIUM_PATH;
    const browser = await chromium.launch({ executablePath });
    try {
      await viewportChecks(browser);
      await documents(browser);
      await games(browser);
      await map(browser);
      await library(browser);
    } finally {
      await browser.close();
    }
  } finally {
    server?.kill();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
