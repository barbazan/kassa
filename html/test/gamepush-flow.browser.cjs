// Run against an extracted GamePush ZIP with test project settings. All SDK calls are mocked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, devices} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(process.argv[2]);
const compiled = fs.readdirSync(path.join(root, 'html')).find(name => name.endsWith('.cache.js'));
const entries = fs.readFileSync(path.join(__dirname, '../build/gwt/extra/html/symbolMaps',
    compiled.replace('.cache.js', '.symbolMap')), 'utf8').split(/\r?\n/).map(line => line.split(','));
const game = 'com.plagame.game.kassa.';
const actors = 'com.badlogic.gdx.scenes.scene2d.';
function symbol(type, name) {
    const row = entries.find(entry => entry[2] === type && entry[3] === name);
    assert(row, `Missing GWT symbol ${type}.${name}`);
    return row[0];
}
const app = symbol(game + 'GameApplication', 'instance');
const current = symbol('com.badlogic.gdx.Game', 'screen');
const hook = symbol(game + 'GameApplication', 'GameApplication');
const paywall = game + 'screens.BuyFullVersionScreen';
const playScreen = game + 'screens.GameScreen';
const buy = symbol(paywall, 'BuyFullVersionScreen');
const play = symbol(playScreen, 'GameScreen');
const dialog = symbol(paywall, 'purchaseSuccessDialog');
const stage = symbol(game + 'screens.BaseScreen', 'stage');
const stageRoot = symbol(actors + 'Stage', 'root');
const scene = symbol(playScreen, 'gameScene');
const products = symbol(game + 'beans.GameScene', 'productCortege');
const children = symbol(actors + 'Group', 'children');
const items = symbol('com.badlogic.gdx.utils.Array', 'items');
const coord = name => symbol(actors + 'Actor', name);
const scan = symbol(game + 'beans.ProductCortege', 'currentProductImage');
const print = symbol('java.lang.Throwable', '$printStackTraceImpl');
const detail = symbol('java.lang.Throwable', 'detailMessage');
const observe = `$wnd.kassaTest = function () {
    var s = ${app} && ${app}.${current};
    var group, item, result = {};
    if (s instanceof ${buy}) {
        group = s.${stage}.${stageRoot};
        item = group.${children}.${items}[2];
        result.screen = s.${dialog} ? 'confirmed' : 'purchase';
    } else if (s instanceof ${play}) {
        group = s.${scene}.${products};
        item = group.${children}.${items}[0];
        result.screen = 'play';
        result.scanning = !!group.${scan};
    }
    if (item && item.${coord('visible')}) result.rect = {
        x: group.${coord('x')} + item.${coord('x')}, y: item.${coord('y')},
        w: item.${coord('width')}, h: item.${coord('height')}
    };
    return result;
};`.replace(/\r?\n/g, '');
const mock = `window[callback]({
    player: {id: 42, ready: Promise.resolve(), on() {}},
    payments: {
        isAvailable: true,
        products: [{tag: 'full_version', price: 250, currencySymbol: '₽'}],
        has: tag => tag === 'full_version' && localStorage.getItem('mock:paid') === 'yes',
        purchase({tag}) {
            window.checkoutCalls = (window.checkoutCalls || 0) + 1;
            if (tag !== 'full_version' || window.cancelCheckout) return Promise.reject('cancel');
            localStorage.setItem('mock:paid', 'yes');
            return Promise.resolve();
        }
    },
    gameStart: () => { window.gameReady = true; },
    gameplayStart: () => { window.playing = true; },
    gameplayStop: () => { window.playing = false; }
});`;

async function clickActor(page, rect) {
    const canvas = page.locator('#embed-html canvas');
    const backing = await canvas.evaluate(el => ({width: el.width, height: el.height}));
    const box = await canvas.boundingBox();
    await page.touchscreen.tap(box.x + (rect.x + rect.w / 2) / backing.width * box.width,
        box.y + (backing.height - rect.y - rect.h / 2) / backing.height * box.height);
}

(async () => {
    const browser = await chromium.launch({
        executablePath: process.env.BROWSER_PATH,
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    });
    try {
        const context = await browser.newContext({...devices['iPhone 13']});
        const page = await context.newPage();
        const errors = [];
        await page.exposeFunction('javaError', error => errors.push(error));
        page.on('pageerror', error => errors.push(error.message));
        if (process.env.BROWSER_DEBUG) {
            page.on('console', message => console.log(message.type(), message.text()));
            page.on('requestfailed', request => console.log(request.url(), request.failure()));
            page.on('pageerror', error => console.error(error));
        }
        page.on('dialog', dialog => dialog.dismiss());
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.pathname.endsWith('/game-score.js')) {
                const callback = url.searchParams.get('callback');
                return route.fulfill({contentType: 'application/javascript',
                    body: 'const callback = ' + JSON.stringify(callback) + ';' + mock});
            }
            if (url.hostname !== 'kassa.test') return route.abort();
            const file = path.resolve(root, '.' + url.pathname);
            if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
            if (!file.endsWith('.cache.js')) return route.fulfill({path: file});
            const raw = fs.readFileSync(file, 'utf8');
            const entry = 'function ' + hook + '(';
            const stackTrace = new RegExp('function ' + print.replaceAll('$', '\\$') + '\\(([^,)]*)[^)]*\\)\\{');
            assert(raw.includes(entry) && stackTrace.test(raw), 'GWT test observers must be installed');
            const source = raw.replace(entry, observe + entry).replace(stackTrace,
                (match, self) => match + `$wnd.javaError(${self}.${detail});`);
            return route.fulfill({contentType: 'application/javascript', body: source});
        });
        await page.goto('https://kassa.test/index.html');
        await page.waitForFunction(() => window.gameReady && window.kassaTest().screen === 'purchase');
        assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
        assert.equal(await page.evaluate(() => window.kassaGamePush.price('full_version')), '250 руб.');
        await page.evaluate(() => window.cancelCheckout = true);
        await clickActor(page, await page.evaluate(() => window.kassaTest().rect));
        await page.waitForFunction(() => window.checkoutCalls === 1);
        assert.equal(await page.evaluate(() => window.kassaTest().screen), 'purchase');
        await page.evaluate(() => window.cancelCheckout = false);
        await clickActor(page, await page.evaluate(() => window.kassaTest().rect));
        await page.waitForFunction(() => window.kassaTest().screen === 'confirmed');
        assert.equal(await page.evaluate(() => window.checkoutCalls), 2);

        await page.reload();
        await page.waitForFunction(() => window.kassaTest?.().screen === 'play' &&
            window.kassaTest().rect && window.playing);
        assert.equal(await page.evaluate(() => window.checkoutCalls), undefined);
        const canvas = page.locator('#embed-html canvas');
        const rect = await page.evaluate(() => window.kassaTest().rect);
        const cssWidth = (await canvas.boundingBox()).width;
        const backingWidth = await canvas.evaluate(el => el.width);
        assert(Math.max(rect.w, rect.h) * cssWidth / backingWidth >= 80, 'Product should be large enough on Retina');
        await clickActor(page, rect);
        await page.waitForFunction(() => window.kassaTest().scanning);
        await page.setViewportSize({width: 844, height: 390});
        await page.waitForFunction(() => {
            const canvas = document.querySelector('#embed-html canvas');
            return canvas.clientWidth === 844 && window.kassaTest().rect;
        });
        const landscape = await page.evaluate(() => window.kassaTest().rect);
        assert(Math.max(landscape.w, landscape.h) >= 80 * 3);

        assert.deepEqual(errors, []);
        console.log('GamePush: catalog, cancellation, purchase, restore and product tap at DPR 3 passed');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
