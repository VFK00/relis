import { UI_LANGUAGES } from '@relis/engine/client';
import type { RequestMessage, StatusReply, TestReply } from './shared/messages.ts';
import { getSettings, isDomainDisabled, updateSettings } from './shared/settings.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function fillLanguages(select: HTMLSelectElement, value: string): void {
  select.replaceChildren(
    ...UI_LANGUAGES.map((l) => {
      const option = document.createElement('option');
      option.value = l.code;
      option.textContent = l.label;
      return option;
    }),
  );
  select.value = value;
}

async function currentHost(): Promise<string | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  try {
    const url = new URL(tab?.url ?? '');
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname : null;
  } catch {
    return null;
  }
}

async function refreshStatus(): Promise<void> {
  const settings = await getSettings();
  const pill = $<HTMLSpanElement>('status');
  const detail = $<HTMLParagraphElement>('statusDetail');
  pill.className = 'pill';
  pill.textContent = 'Vérification…';
  const test = (await browser.runtime.sendMessage({ type: 'testApi', apiUrl: settings.apiUrl } satisfies RequestMessage)) as TestReply;
  if (test.ok) {
    pill.classList.add('ok');
    pill.textContent = 'Serveur connecté';
    detail.textContent = `${settings.apiUrl} · ${test.languages} langues`;
  } else if (settings.localFallback) {
    pill.classList.add('warn');
    pill.textContent = 'Moteur intégré';
    detail.textContent = `Serveur ${settings.apiUrl} injoignable : analyse locale dans le navigateur.`;
  } else {
    pill.classList.add('err');
    pill.textContent = 'Hors ligne';
    detail.textContent = `Serveur ${settings.apiUrl} injoignable (${test.error}).`;
  }
  const status = (await browser.runtime.sendMessage({ type: 'status' } satisfies RequestMessage)) as StatusReply;
  if (status.lastVia) detail.textContent += ` Dernière analyse : ${status.lastVia === 'api' ? 'serveur' : 'moteur intégré'}.`;
}

async function init(): Promise<void> {
  $('version').textContent = `v${browser.runtime.getManifest().version}`;
  // sidebarAction.open() n'est accepté que pendant un geste de l'utilisateur : appel direct, sans await avant.
  $('openSidebar').addEventListener('click', () => {
    void browser.sidebarAction.open().finally(() => window.close());
  });
  $('openEditor').addEventListener('click', () => {
    void browser.runtime.sendMessage({ type: 'openEditor' } satisfies RequestMessage).then(() => window.close());
  });
  const settings = await getSettings();
  const host = await currentHost();
  const enabled = $<HTMLInputElement>('enabled');
  const siteEnabled = $<HTMLInputElement>('siteEnabled');
  enabled.checked = settings.enabled;
  $('host').textContent = host ?? 'Page non prise en charge';
  siteEnabled.disabled = !host;
  siteEnabled.checked = host ? !isDomainDisabled(host, settings) : false;

  enabled.addEventListener('change', () => void updateSettings({ enabled: enabled.checked }));
  siteEnabled.addEventListener('change', async () => {
    if (!host) return;
    const current = await getSettings();
    const domains = current.disabledDomains.filter((d) => d !== host.toLowerCase());
    if (!siteEnabled.checked) domains.push(host.toLowerCase());
    await updateSettings({ disabledDomains: domains });
  });

  const language = $<HTMLSelectElement>('language');
  fillLanguages(language, settings.language);
  language.addEventListener('change', () => void updateSettings({ language: language.value }));

  $('options').addEventListener('click', () => {
    void browser.runtime.openOptionsPage();
    window.close();
  });

  // Firefox (MV3) peut laisser l'accès aux sites à l'appréciation de l'utilisateur.
  const origins = { origins: ['<all_urls>'] };
  if (!(await browser.permissions.contains(origins))) {
    $('permission').classList.remove('hidden');
    $('grant').addEventListener('click', async () => {
      if (await browser.permissions.request(origins)) $('permission').classList.add('hidden');
    });
  }

  await refreshStatus();
}

void init();
