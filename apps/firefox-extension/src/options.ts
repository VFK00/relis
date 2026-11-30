import { UI_LANGUAGES } from '@relis/engine/client';
import type { RequestMessage, TestReply } from './shared/messages.ts';
import { getSettings, updateSettings, type ExtensionSettings } from './shared/settings.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lines = (value: string) => value.split('\n').map((l) => l.trim()).filter(Boolean);

let savedTimer: ReturnType<typeof setTimeout> | undefined;
async function save(patch: Partial<ExtensionSettings>): Promise<void> {
  await updateSettings(patch);
  const badge = $('saved');
  badge.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => badge.classList.remove('show'), 1400);
}

function bindText(id: 'apiUrl' | 'username' | 'apiKey', value: string): void {
  const input = $<HTMLInputElement>(id);
  input.value = value;
  input.addEventListener('change', () => void save({ [id]: input.value.trim() }));
}

function bindList(id: 'disabledDomains' | 'personalDictionary' | 'disabledRules', value: string[]): void {
  const area = $<HTMLTextAreaElement>(id);
  area.value = value.join('\n');
  area.addEventListener('change', () => void save({ [id]: lines(area.value) }));
}

function bindSwitch(id: 'localFallback' | 'checkContentEditable', value: boolean): void {
  const input = $<HTMLInputElement>(id);
  input.checked = value;
  input.addEventListener('change', () => void save({ [id]: input.checked }));
}

async function init(): Promise<void> {
  const settings = await getSettings();
  bindText('apiUrl', settings.apiUrl);
  bindText('username', settings.username);
  bindText('apiKey', settings.apiKey);
  bindSwitch('localFallback', settings.localFallback);
  bindSwitch('checkContentEditable', settings.checkContentEditable);
  bindList('disabledDomains', settings.disabledDomains);
  bindList('personalDictionary', settings.personalDictionary);
  bindList('disabledRules', settings.disabledRules);

  const language = $<HTMLSelectElement>('language');
  language.replaceChildren(
    ...UI_LANGUAGES.map((l) => {
      const option = document.createElement('option');
      option.value = l.code;
      option.textContent = l.label;
      return option;
    }),
  );
  language.value = settings.language;
  language.addEventListener('change', () => void save({ language: language.value }));

  const level = $<HTMLSelectElement>('level');
  level.value = settings.level;
  level.addEventListener('change', () => void save({ level: level.value === 'picky' ? 'picky' : 'default' }));

  $('serverForm').addEventListener('submit', (event) => event.preventDefault());
  $('test').addEventListener('click', async () => {
    const url = $<HTMLInputElement>('apiUrl').value.trim();
    const result = $('testResult');
    result.textContent = 'Connexion…';
    await save({ apiUrl: url });
    const reply = (await browser.runtime.sendMessage({ type: 'testApi', apiUrl: url } satisfies RequestMessage)) as TestReply;
    result.textContent = reply.ok ? `Connecté : ${reply.languages} langues disponibles.` : `Injoignable : ${reply.error}`;
    result.style.color = reply.ok ? 'var(--ok)' : 'var(--err)';
  });
}

void init();
