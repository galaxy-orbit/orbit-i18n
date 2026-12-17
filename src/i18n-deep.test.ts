import { describe, test, expect } from 'bun:test';
import { I18nService } from './i18n.service';
import { I18nModule, I18N_OPTIONS, I18N_SERVICE } from './i18n.module';

const translations = {
  en: {
    greeting: 'Hello {name}!',
    nested: { deep: { value: 'Deep value for {user}' } },
    count: 'Items: {count}',
    plain: 'No placeholders',
    'dash-key': 'Dash value',
    section: 'Not a string tree leaf',
  },
  vi: {
    greeting: 'Xin chào {name}!',
  },
  fr: {
    greeting: 'Bonjour {name}!',
  },
};

describe('I18nService — interpolation and lookup edge cases', () => {
  const i18n = new I18nService({ translations, defaultLocale: 'en', fallbackLocale: 'vi' });

  test('custom interpolation delimiters', () => {
    const custom = new I18nService({
      translations: { en: { msg: 'Hi {{name}}, you have {{n}}' } },
      defaultLocale: 'en',
      interpolation: { start: '{{', end: '}}' },
    });
    expect(custom.t('msg', { name: 'Ada', n: 3 })).toBe('Hi Ada, you have 3');
    expect(custom.t('msg')).toBe('Hi {{name}}, you have {{n}}');
  });

  test('interpolation replaces repeated placeholders and stringifies values', () => {
    const svc = new I18nService({
      translations: { en: { msg: '{x} and {x} plus {n} and {b}' } },
      defaultLocale: 'en',
    });
    expect(svc.t('msg', { x: 'A', n: 2, b: false })).toBe('A and A plus 2 and false');
  });

  test('lookup returns key for missing locales, missing branches, non-string leaves, and invalid keys', () => {
    expect(i18n.t('plain', undefined, 'de')).toBe('plain');
    expect(i18n.t('nested.missing.path')).toBe('nested.missing.path');
    expect(i18n.t('nested.deep.value', { user: 'Lin' })).toBe('Deep value for Lin');
    expect(i18n.t('plain.extra')).toBe('plain.extra');
    expect(i18n.t('')).toBe('');
    // A non-string leaf resolves to the key itself
    expect(i18n.t('dash-key')).toBe('Dash value');
    expect(i18n.t('nested')).toBe('nested');
  });

  test('fallback locale is used when the requested locale lacks the key', () => {
    // fr has greeting but not plain; vi has greeting but not nested.deep.value
    expect(i18n.t('greeting', { name: 'Mia' }, 'fr')).toBe('Bonjour Mia!');
    expect(i18n.t('greeting', { name: 'Mia' }, 'vi')).toBe('Xin chào Mia!');
    expect(i18n.t('nested.deep.value', { user: 'X' }, 'fr')).toBe('nested.deep.value');
    // Default 'en' has plain, but an explicit unknown locale falls back to 'vi',
    // which does not define 'plain', so the key itself is returned.
    expect(i18n.t('plain', undefined, 'fr')).toBe('plain');
  });

  test('has() checks the requested or default locale only', () => {
    expect(i18n.has('greeting')).toBe(true);
    expect(i18n.has('greeting', 'vi')).toBe(true);
    expect(i18n.has('plain', 'vi')).toBe(false);
    expect(i18n.has('nested.deep.value', 'en')).toBe(true);
    expect(i18n.has('nested.missing', 'en')).toBe(false);
  });

  test('locales() lists all configured translation trees', () => {
    expect(i18n.locales().sort()).toEqual(['en', 'fr', 'vi']);
  });
});

describe('I18nService — resolveLocale precedence', () => {
  const i18n = new I18nService({ translations, defaultLocale: 'en' });

  test('query lang and locale params take precedence over headers', () => {
    const req = new Request('https://x.test/p?lang=vi&locale=fr', {
      headers: { 'x-locale': 'fr', 'accept-language': 'en' },
    });
    expect(i18n.resolveLocale(req)).toBe('vi');
    const localeReq = new Request('https://x.test/p?locale=fr');
    expect(i18n.resolveLocale(localeReq)).toBe('fr');
    // Unsupported query value falls through to header / accept-language
    const unsupported = new Request('https://x.test/p?lang=de', { headers: { 'x-locale': 'vi' } });
    expect(i18n.resolveLocale(unsupported)).toBe('vi');
  });

  test('x-locale header is honored when supported', () => {
    const req = new Request('https://x.test/p', { headers: { 'x-locale': 'fr', 'accept-language': 'vi' } });
    expect(i18n.resolveLocale(req)).toBe('fr');
    const unsupported = new Request('https://x.test/p', { headers: { 'x-locale': 'de', 'accept-language': 'vi-VN,vi;q=0.9' } });
    expect(i18n.resolveLocale(unsupported)).toBe('vi');
  });

  test('accept-language strips region and quality values', () => {
    expect(i18n.resolveLocale(new Request('https://x.test/', { headers: { 'accept-language': 'de-DE,fr-FR;q=0.8,en;q=0.5' } }))).toBe('fr');
    expect(i18n.resolveLocale(new Request('https://x.test/', { headers: { 'accept-language': 'en-GB;q=1.0' } }))).toBe('en');
  });

  test('returns the default locale when nothing matches', () => {
    expect(i18n.resolveLocale(new Request('https://x.test/'))).toBe('en');
    expect(i18n.resolveLocale(new Request('https://x.test/', { headers: { 'accept-language': 'ja,ko' } }))).toBe('en');
  });
});

describe('I18nModule wiring', () => {
  test('forRoot provides options, service factory, and aliases', () => {
    const dyn = I18nModule.forRoot({ translations, defaultLocale: 'en', fallbackLocale: 'vi' });
    expect(dyn.global).toBe(true);
    const tokens = dyn.providers!.map((p: any) => (typeof p === 'function' ? p : p.provide));
    expect(tokens).toContain(I18N_OPTIONS);
    expect(tokens).toContain(I18N_SERVICE);
    expect(tokens).toContain(I18nService);
    expect(dyn.exports).toEqual([I18N_SERVICE, I18nService, I18N_OPTIONS]);

    const options = (dyn.providers!.find((p: any) => (p as any).provide === I18N_OPTIONS) as any).useValue;
    expect(options.defaultLocale).toBe('en');
    const factory = (dyn.providers!.find((p: any) => (p as any).provide === I18N_SERVICE) as any).useFactory;
    const service = factory(options);
    expect(service).toBeInstanceOf(I18nService);
    expect(service.t('greeting', { name: 'Orbit' })).toBe('Hello Orbit!');
  });

  test('forRootAsync resolves options through async factory and defaults inject', async () => {
    const dyn = I18nModule.forRootAsync({
      inject: ['CFG'],
      useFactory: async (cfg: any) => ({ translations, defaultLocale: cfg.locale }),
    });
    expect(dyn.global).toBe(true);
    const optionsProvider = dyn.providers!.find((p: any) => (p as any).provide === I18N_OPTIONS) as any;
    expect(optionsProvider.inject).toEqual(['CFG']);
    const options = await optionsProvider.useFactory({ locale: 'vi' });
    expect(options.defaultLocale).toBe('vi');
    const factory = (dyn.providers!.find((p: any) => (p as any).provide === I18N_SERVICE) as any).useFactory;
    const service = factory(options);
    expect(service.t('greeting', { name: 'Orbit' })).toBe('Xin chào Orbit!');

    const bare = I18nModule.forRootAsync({ useFactory: () => ({ translations, defaultLocale: 'en' }) });
    expect((bare.providers!.find((p: any) => (p as any).provide === I18N_OPTIONS) as any).inject).toEqual([]);
  });
});
