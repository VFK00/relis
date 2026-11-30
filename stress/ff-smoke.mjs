import * as ff from './ff.mjs';
try {
  const info = await ff.start(); console.log(info);
  await ff.goto('smoke.html');
  console.log('marker', await ff.evaluate(`document.documentElement.getAttribute('data-relis-ext')`));
  await ff.realClick(`document.getElementById('t')`);
  await ff.sleep(2500);
  console.log(await ff.evaluate(`JSON.stringify({ badge: [...document.querySelectorAll('.relis-badge')].map(b => b.textContent + '/' + b.style.display), lines: document.querySelectorAll('.relis-underline').length, nodes: document.querySelectorAll('[data-relis="root"] *').length })`));
  console.log('rss', ff.firefoxRssMB(), 'Mo');
  console.log(ff.consoleLog.slice(0, 10));
} catch (e) { console.error('ERR', e); } finally { await ff.stop(); }
