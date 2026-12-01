import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const home = process.argv[2] || 'https://xingchenyd.github.io/actlift/';
const browser = await chromium.launch({executablePath:process.env.ACTLIFT_CHROMIUM_EXECUTABLE_PATH});
try {
  for (const viewport of [{width:1440,height:960},{width:390,height:844}]) {
    const page = await browser.newPage({viewport});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('response', r=>{if (r.status() >= 400) errors.push(r.status()+' '+r.url());});
    const response = await page.goto(home,{waitUntil:'domcontentloaded',timeout:45000});
    assert.equal(response.status(),200);
    await page.locator('#comparison .verdict.bad').waitFor();
    const frame = page.frameLocator('#demo');
    const cards = frame.locator('.card-title');
    await cards.first().waitFor();
    assert.deepEqual(await cards.allTextContents(),['Layout','Copy','Proof']);
    await frame.locator('.move').first().click();
    await page.waitForFunction(()=>document.querySelector('#live-event').textContent.includes('["b","a","c"]'));
    await page.locator('[data-case="new-host"]').click();
    await frame.getByText('字幕').waitFor();
    assert.deepEqual(await cards.allTextContents(),['字幕','色彩']);
    await page.locator('#lang').click();
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    for (const topic of ['queue','upstream']) {
      for (const outcome of ['pass','negative']) {
        const endpoint = new URL('evidence/'+topic+'-'+outcome+'.json',home).href;
        const result = await page.request.get(endpoint);
        assert.equal(result.status(),200);
        assert.equal((await result.json()).passed,outcome === 'pass');
      }
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
    console.log(viewport.width+'×'+viewport.height+' passed at '+home);
    await page.close();
  }
} finally { await browser.close(); }
