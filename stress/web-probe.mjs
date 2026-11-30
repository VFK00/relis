import * as ff from './ff.mjs';
import { frText } from './corpus.mjs';
await ff.start({ noExtension: true });
try {
  await ff.goto('http://127.0.0.1:18173/'); await ff.sleep(1500);
  for (const n of [100000, 100001]) {
    await ff.evaluate(`(() => { const t = document.querySelector('textarea'); t.focus(); t.select(); return document.execCommand('insertText', false, ${JSON.stringify(frText(n))}); })()`);
    await ff.sleep(5000);
    const txt = await ff.evaluate(`document.body.innerText.replace(/\\s+/g, ' ')`);
    const m = /(.{0,100}(?:limite|trop long|exceeds|too long|maximum|413).{0,100})/i.exec(txt);
    console.log(n, 'marks', await ff.evaluate(`document.querySelectorAll('mark.hl').length`), '| extrait :', m ? m[1] : '(aucun message de limite)', '| cta :', await ff.evaluate(`document.querySelector('.cta')?.textContent`));
  }
} finally { await ff.stop(); }
