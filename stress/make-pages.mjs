import { writeFileSync } from 'node:fs';
import { frText, FR_SENTENCES } from './corpus.mjs';
const head = (title) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:20px} textarea{width:700px;height:200px;display:block;margin:8px 0} [contenteditable]{border:1px solid #888;padding:8px;width:700px;min-height:100px}</style></head><body>`;
const lag = `<script>window.__lag={max:0,samples:0,over50:0,over200:0};(function(){let last=performance.now();setInterval(()=>{const now=performance.now();const d=now-last-10;last=now;window.__lag.samples++;if(d>window.__lag.max)window.__lag.max=d;if(d>50)window.__lag.over50++;if(d>200)window.__lag.over200++;},10);})();window.__resetLag=()=>{window.__lag={max:0,samples:0,over50:0,over200:0}};</script>`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
writeFileSync('pages/typing.html', head('typing') + lag + `<textarea id="t"></textarea><input id="i" type="text" style="width:700px"></body></html>`);
writeFileSync('pages/big.html', head('big') + lag + `<textarea id="t19"></textarea><textarea id="t100"></textarea><textarea id="t20001"></textarea><script>document.getElementById('t19').value=${JSON.stringify(frText(19900))};document.getElementById('t100').value=${JSON.stringify(frText(100000))};document.getElementById('t20001').value=${JSON.stringify(frText(20001))};</script></body></html>`);
let many = head('many') + lag;
for (let i = 0; i < 500; i++) many += `<textarea class="m" id="m${i}" style="height:40px">${esc(FR_SENTENCES[i % FR_SENTENCES.length])} n°${i}</textarea>`;
writeFileSync('pages/many.html', many + '</body></html>');
writeFileSync('pages/churn.html', head('churn') + lag + `<div id="host"></div><script>
window.__churn = async (n, wait, kind) => {
  const host = document.getElementById('host'); const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const el = kind === 'ce' ? Object.assign(document.createElement('div'), { contentEditable: 'true', textContent: "Je suis aller a l'ecole " + i }) : Object.assign(document.createElement(kind === 'input' ? 'input' : 'textarea'), { value: "Je suis aller a l'ecole " + i });
    host.appendChild(el); el.focus(); el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    if (wait) await new Promise(r => setTimeout(r, wait));
    el.remove();
  }
  await new Promise(r => setTimeout(r, 1500));
  return performance.now() - t0;
};
window.__count = () => JSON.stringify({ overlayNodes: document.querySelectorAll('[data-relis="root"] *').length, roots: document.querySelectorAll('[data-relis="root"]').length, mirrors: document.querySelectorAll('.relis-mirror').length, badges: document.querySelectorAll('.relis-badge').length, layers: document.querySelectorAll('[data-relis="root"] > *').length, allNodes: document.getElementsByTagName('*').length });
</script></body></html>`);
// contenteditable géant
const paras = [];
let n = 0;
while (paras.join('').length < 19000) { const s = FR_SENTENCES[n % FR_SENTENCES.length]; const w = s.split(' '); w[1] = `<b>${w[1]}</b>`; if (w[3]) w[3] = `<i>${w[3]}</i>`; if (w[5]) w[5] = `<a href="#">${w[5]}</a>`; paras.push(`<p>${w.join(' ')} (${n})</p>`); n++; }
writeFileSync('pages/ce.html', head('ce') + lag + `<div id="ce" contenteditable="true">${paras.join('\n')}</div><div id="ce100" contenteditable="true">${Array.from({ length: 1400 }, (_, i) => `<p>${FR_SENTENCES[i % 25]} <b>${i}</b></p>`).join('')}</div></body></html>`);
// pièges « Tout corriger »
const traps = {
  emoji: "😀 Je suis aller a l'ecole 👨‍👩‍👧‍👦 , c'est une erreure 🇫🇷 !",
  malgre: "Malgré qu'il soit tard, on continue de de travailler.",
  overlap: "Il y a beaucoups de problèmes dans ce texte texte . Au jour d'aujourd'hui , on a monté en haut de la tour.",
  chevals: 'Les chevals sont dans le prés , ils mange.',
  nfd: "Je suis allé à l'école , c'est une erreure évidente .".normalize('NFD'),
  crlf: "Je suis aller a l'ecole.\nUne erreure ici .\n\nMalgré qu'il pleuve.",
  combining: '́erreure et Zalgo e̶r̶r̶e̶u̶r̶e ici .',
};
let tp = head('traps') + lag;
for (const [k, v] of Object.entries(traps)) tp += `<textarea id="tr-${k}">${esc(v)}</textarea>`;
tp += `<div id="ce-fmt" contenteditable="true"><p>Je suis <b>aller</b> a l'<i>ecole</i> 😀 . C'est une <a href="#x">erreure</a> !</p><p><b>Au jour</b> d'aujourd'hui , il faut que tu <u>fais</u> attention.</p><p>Malgré <span style="color:red">qu'il</span> soit tard , texte <b>texte</b>.</p><ul><li>une erreure</li><li>deux  erreure</li></ul></div>`;
tp += `<div id="ce-plain" contenteditable="true">Je suis aller a l'ecole 😀 , c'est une erreure !</div>`;
writeFileSync('pages/traps.html', tp + `<script>window.__traps=${JSON.stringify(traps)}</script></body></html>`);
writeFileSync('pages/progr.html', head('progr') + lag + `<textarea id="p"></textarea><div id="pce" contenteditable="true">Texte initial sans faute.</div></body></html>`);
console.log('pages ok');
