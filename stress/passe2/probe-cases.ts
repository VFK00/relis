import { Engine } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';
const engine = new Engine({ dictionaries: fileDictionaryProvider() });
const cases: Array<[string, string]> = JSON.parse(process.argv[2]!);
for (const [text, language] of cases) {
  const r = await engine.check({ text, language });
  console.log(JSON.stringify(text), language, '→', r.language.code, r.matches.map((m) => `${m.rule.id}:${JSON.stringify(text.slice(m.offset, m.offset + m.length))}→${JSON.stringify(m.replacements.slice(0, 3).map((x) => x.value))}${m.confident ? '✓' : ''}`).join('  '));
}
