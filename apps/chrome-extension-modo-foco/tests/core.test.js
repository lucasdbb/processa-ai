// Testes da lógica pura: normalização de domínios e tempo.
// Rodar na pasta da extensão: npm test   (ou: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';

const MIN = 60 * 1000;
const ok = (input) => C.normalizeDomain(input).domain;
const err = (input) => C.normalizeDomain(input).error;

test('normalizeDomain: aceita domínio puro e URL completa', () => {
  assert.equal(ok('web.whatsapp.com'), 'web.whatsapp.com');
  assert.equal(ok('instagram.com'), 'instagram.com');
  assert.equal(ok('https://www.instagram.com/explore/?hl=pt'), 'instagram.com');
  assert.equal(ok('http://web.whatsapp.com/'), 'web.whatsapp.com');
  assert.equal(ok('  WWW.YouTube.COM/watch?v=abc  '), 'youtube.com');
  assert.equal(ok('instagram.com:8080/path'), 'instagram.com');
  assert.equal(ok('www.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(ok('m.facebook.com#topo'), 'm.facebook.com');
  assert.equal(ok('instagram.com.'), 'instagram.com');
});

test('normalizeDomain: www só sai quando sobra um domínio', () => {
  assert.equal(ok('www.com'), 'www.com');
  assert.equal(ok('www2.example.com'), 'www2.example.com');
});

test('normalizeDomain: domínio com acento vira punycode', () => {
  assert.equal(ok('café.com.br'), 'xn--caf-dma.com.br');
  assert.equal(ok('https://www.açaí.com/'), 'xn--aa-4iaz.com');
});

test('normalizeDomain: recusa valores inválidos com o motivo', () => {
  assert.equal(err(''), 'empty');
  assert.equal(err('   '), 'empty');
  assert.equal(err('instagram'), 'invalid');
  assert.equal(err('localhost'), 'invalid');
  assert.equal(err('insta gram.com'), 'invalid');
  assert.equal(err('*.instagram.com'), 'invalid');
  assert.equal(err('-abc.com'), 'invalid');
  assert.equal(err('abc-.com'), 'invalid');
  assert.equal(err('exemplo.c'), 'invalid');
  assert.equal(err('exemplo.123'), 'invalid');
  assert.equal(err('https://'), 'invalid');
  assert.equal(err('user@instagram.com'), 'invalid');
  assert.equal(err(`${'a'.repeat(64)}.com`), 'invalid');
  assert.equal(err('chrome://extensions'), 'scheme');
  assert.equal(err('ftp://arquivos.com'), 'scheme');
  assert.equal(err('javascript:alert(1)'), 'scheme');
  assert.equal(err('file:///etc/passwd'), 'scheme');
  assert.equal(err('192.168.0.1'), 'ip');
  assert.equal(err('http://[::1]/'), 'ip');
});

test('coveredBy: domínio cobre os subdomínios, e não o contrário', () => {
  const sites = ['whatsapp.com', 'instagram.com'];
  assert.equal(C.coveredBy('web.whatsapp.com', sites), 'whatsapp.com');
  assert.equal(C.coveredBy('whatsapp.com', sites), 'whatsapp.com');
  assert.equal(C.coveredBy('a.b.instagram.com', sites), 'instagram.com');
  assert.equal(C.coveredBy('notwhatsapp.com', sites), null);
  assert.equal(C.coveredBy('whatsapp.com.evil.net', sites), null);
  assert.equal(C.coveredBy('whatsapp.com', ['web.whatsapp.com']), null);
  assert.equal(C.coveredBy('', sites), null);
});

test('originPattern e hostOf', () => {
  assert.equal(C.originPattern('instagram.com'), '*://*.instagram.com/*');
  assert.equal(C.hostOf('https://Web.WhatsApp.com/x'), 'web.whatsapp.com');
  assert.equal(C.hostOf('chrome-extension://abc/src/blocked.html'), '');
  assert.equal(C.hostOf('lixo'), '');
});

test('validateMinutes: de 1 minuto a 12 horas, só inteiros', () => {
  assert.deepEqual(C.validateMinutes('25'), { ok: true, minutes: 25 });
  assert.deepEqual(C.validateMinutes(1), { ok: true, minutes: 1 });
  assert.deepEqual(C.validateMinutes('720'), { ok: true, minutes: 720 });
  assert.equal(C.validateMinutes('0').error, 'range');
  assert.equal(C.validateMinutes('721').error, 'range');
  assert.equal(C.validateMinutes('-5').error, 'invalid');
  assert.equal(C.validateMinutes('2.5').error, 'invalid');
  assert.equal(C.validateMinutes('abc').error, 'invalid');
  assert.equal(C.validateMinutes('').error, 'invalid');
});

test('término absoluto: computeEnd, remainingMs e isActive', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  const endAt = C.computeEnd(now, 25);
  assert.equal(endAt - now, 25 * MIN);
  assert.equal(C.remainingMs(endAt, now + 10 * MIN), 15 * MIN);
  assert.equal(C.remainingMs(endAt, endAt + 1), 0);
  const focus = { endAt };
  assert.equal(C.isActive(focus, endAt - 1), true);
  assert.equal(C.isActive(focus, endAt), false, 'no instante do término o foco já acabou');
  assert.equal(C.isActive(null, now), false);
  assert.equal(C.isActive({ endAt: NaN }, now), false);
});

test('relógio atrasado: o foco não termina antes (o término é um horário fixo)', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  const focus = { endAt: C.computeEnd(now, 30) };
  const clockSetBack = now - 60 * MIN;
  assert.equal(C.isActive(focus, clockSetBack), true);
  assert.equal(C.remainingMs(focus.endAt, clockSetBack), 90 * MIN, 'fica mais longo, nunca mais curto');
  assert.equal(C.reconcileAction(focus, clockSetBack), 'apply');
});

test('extendEnd: só prolonga, nunca encurta, e no máximo 12 h à frente', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  const focus = { endAt: C.computeEnd(now, 30) };
  const r = C.extendEnd(focus, now, 15);
  assert.equal(r.ok, true);
  assert.equal(r.endAt - focus.endAt, 15 * MIN);
  assert.equal(C.extendEnd(focus, now, -5).error, 'invalid', 'minutos negativos encurtariam');
  assert.equal(C.extendEnd(focus, now, 0).error, 'invalid');
  assert.equal(C.extendEnd(focus, now, 1.5).error, 'invalid');
  assert.equal(C.extendEnd(focus, focus.endAt, 15).error, 'inactive', 'foco já terminado não se prolonga');
  assert.equal(C.extendEnd(focus, now, 700).error, 'tooLong');
  assert.equal(C.extendEnd(focus, now, 690).ok, true, '30 + 690 = 720 minutos, o limite');
});

test('siteChangeError: durante o foco, remover é proibido e adicionar é permitido', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  const focus = { endAt: now + MIN };
  assert.equal(C.siteChangeError(focus, now, 'remove'), 'locked');
  assert.equal(C.siteChangeError(focus, now, 'add'), null);
  assert.equal(C.siteChangeError(focus, now + MIN, 'remove'), null, 'depois do término volta a poder remover');
  assert.equal(C.siteChangeError(null, now, 'remove'), null);
});

test('reconcileAction: recria se não passou do término, encerra se passou', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  assert.equal(C.reconcileAction(null, now), 'idle');
  assert.equal(C.reconcileAction({ endAt: now + 1 }, now), 'apply');
  assert.equal(C.reconcileAction({ endAt: now }, now), 'finish');
  assert.equal(C.reconcileAction({ endAt: now - 3 * 24 * 60 * MIN }, now), 'finish', 'Chrome reaberto dias depois');
});

test('formatCountdown, badgeText e formatDuration', () => {
  assert.equal(C.formatCountdown(25 * MIN), '25:00');
  assert.equal(C.formatCountdown(25 * MIN - 1), '25:00', 'arredonda para cima');
  assert.equal(C.formatCountdown(59 * 1000 + 1), '01:00');
  assert.equal(C.formatCountdown(3909 * 1000), '1:05:09');
  assert.equal(C.formatCountdown(0), '00:00');
  assert.equal(C.formatCountdown(-5), '00:00');
  assert.equal(C.badgeText(25 * MIN), '25m');
  assert.equal(C.badgeText(30 * 1000), '1m');
  assert.equal(C.badgeText(150 * MIN), '3h');
  assert.equal(C.badgeText(0), '');
  assert.equal(C.formatDuration(25), '25 min');
  assert.equal(C.formatDuration(90), '1 h 30 min');
  assert.equal(C.formatDuration(720), '12 h');
});

test('formatClock e isNextDay', () => {
  const start = new Date(2026, 11, 7, 22, 30).getTime();
  const end = C.computeEnd(start, 150);
  assert.equal(C.formatClock(end, 'pt-BR'), '01:00');
  assert.equal(C.isNextDay(start, end), true);
  assert.equal(C.isNextDay(start, C.computeEnd(start, 20)), false);
});

test('remainingFraction: anel de progresso de 1 (início) a 0 (fim)', () => {
  const startedAt = Date.UTC(2026, 11, 7, 14, 0);
  const focus = { startedAt, endAt: startedAt + 40 * MIN };
  assert.equal(C.remainingFraction(focus, startedAt), 1);
  assert.equal(C.remainingFraction(focus, startedAt + 10 * MIN), 0.75);
  assert.equal(C.remainingFraction(focus, focus.endAt), 0);
  assert.equal(C.remainingFraction(focus, focus.endAt + MIN), 0);
  assert.equal(C.remainingFraction(focus, startedAt - 60 * MIN), 1, 'relógio atrasado não passa de 1');
  assert.equal(C.remainingFraction(null, startedAt), 0);
});

test('availableSuggestions: some o que já está ou está coberto na lista', () => {
  const domains = (sites) => C.availableSuggestions(sites).map((s) => s.domain);
  assert.equal(domains([]).length, C.SUGGESTIONS.length);
  assert.ok(!domains(['instagram.com']).includes('instagram.com'));
  assert.ok(!domains(['whatsapp.com']).includes('web.whatsapp.com'), 'whatsapp.com cobre web.whatsapp.com');
  assert.ok(domains(['web.whatsapp.com']).includes('instagram.com'));
  for (const s of C.SUGGESTIONS) assert.equal(C.normalizeDomain(s.domain).domain, s.domain, `${s.domain} já normalizado`);
});

test('recordAttempt: conta por site, só durante o foco e só em site bloqueado', () => {
  const now = Date.UTC(2026, 11, 7, 14, 0);
  let focus = { startedAt: now, endAt: now + 30 * MIN, sites: ['instagram.com', 'web.whatsapp.com'] };
  focus = C.recordAttempt(focus, 'm.instagram.com', now + MIN);
  focus = C.recordAttempt(focus, 'instagram.com', now + 2 * MIN);
  focus = C.recordAttempt(focus, 'web.whatsapp.com', now + 3 * MIN);
  assert.deepEqual(focus.attempts, { 'instagram.com': 2, 'web.whatsapp.com': 1 });
  assert.equal(C.totalAttempts(focus), 3);
  assert.equal(C.recordAttempt(focus, 'example.com', now + MIN), null, 'site fora da lista');
  assert.equal(C.recordAttempt(focus, 'instagram.com', focus.endAt), null, 'foco terminado');
  assert.equal(C.totalAttempts(null), 0);
});

test('histórico: entrada do foco, limite de tamanho e estatística do dia', () => {
  const day = new Date(2026, 11, 7, 9, 0).getTime();
  const focus = { startedAt: day, endAt: day + 25 * MIN, sites: ['a.com', 'b.com'], attempts: { 'a.com': 2 } };
  const entry = C.historyEntry(focus);
  assert.deepEqual(entry, { startedAt: day, endAt: day + 25 * MIN, minutes: 25, sites: 2, attempts: 2 });
  let history = [];
  for (let i = 0; i < C.MAX_HISTORY + 5; i++) history = C.addToHistory(history, { ...entry, startedAt: day - i });
  assert.equal(history.length, C.MAX_HISTORY);
  const yesterday = { ...entry, startedAt: day - 24 * 60 * MIN, minutes: 90 };
  const stats = C.dayStats([yesterday, entry, { ...entry, minutes: 50 }], day + 8 * 60 * MIN);
  assert.deepEqual(stats, { count: 2, minutes: 75 });
  assert.deepEqual(C.dayStats([], day), { count: 0, minutes: 0 });
});
