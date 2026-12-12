import { describe, expect, it } from 'vitest';
import {
  endOfDay, inferDateOrder, localIso, looksLikePhone, normalizePhone, parseDivider, parseNumericDate, parseTime,
  splitPrePlain, startOfDay,
} from '../../src/shared/parse';

describe('data-pre-plain-text', () => {
  it('separa hora, data e autor', () => {
    expect(splitPrePlain('[14:05, 07/12/2026] Ana Souza: ')).toEqual({ time: '14:05', date: '07/12/2026', author: 'Ana Souza' });
    expect(splitPrePlain('[2:05 PM, 12/7/2026] John: ')).toEqual({ time: '2:05 PM', date: '12/7/2026', author: 'John' });
    expect(splitPrePlain('[09:00, 01/02/2026] +55 11 98765-4321: ')!.author).toBe('+55 11 98765-4321');
  });
  it('autor com dois-pontos no nome', () => {
    expect(splitPrePlain('[10:00, 01/02/2026] Dra.: Ana: ')!.author).toBe('Dra.: Ana');
  });
  it('rejeita texto sem o formato', () => {
    expect(splitPrePlain('Ana: oi')).toBeNull();
    expect(splitPrePlain('')).toBeNull();
  });
});

describe('hora', () => {
  it('24 h e 12 h', () => {
    expect(parseTime('14:05')).toEqual({ h: 14, min: 5 });
    expect(parseTime('2:05 PM')).toEqual({ h: 14, min: 5 });
    expect(parseTime('12:30 AM')).toEqual({ h: 0, min: 30 });
    expect(parseTime('12:30 PM')).toEqual({ h: 12, min: 30 });
    expect(parseTime('2:05 p.m.')).toEqual({ h: 14, min: 5 });
    expect(parseTime('2:05\u202fPM')).toEqual({ h: 14, min: 5 });
    expect(parseTime('14h05')).toEqual({ h: 14, min: 5 });
  });
  it('rejeita o que não é hora', () => {
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('Ontem')).toBeNull();
    expect(parseTime('14:65')).toBeNull();
  });
});

describe('datas', () => {
  it('dia/mês e mês/dia', () => {
    expect(parseNumericDate('07/12/2026', 'dmy')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(parseNumericDate('12/7/2026', 'mdy')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(parseNumericDate('2026-12-07', 'dmy')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(parseNumericDate('7/12/26', 'dmy')).toEqual({ y: 2026, m: 12, d: 7 });
  });
  it('rejeita datas impossíveis', () => {
    expect(parseNumericDate('31/02/2026', 'dmy')).toBeNull();
    expect(parseNumericDate('13/13/2026', 'dmy')).toBeNull();
  });
  it('descobre a ordem pelas amostras e, sem amostra decisiva, pelo idioma', () => {
    expect(inferDateOrder(['25/11/2026', '01/12/2026'], 'en-US')).toBe('dmy');
    expect(inferDateOrder(['11/25/2026'], 'pt-BR')).toBe('mdy');
    expect(inferDateOrder(['01/02/2026'], 'en-US')).toBe('mdy');
    expect(inferDateOrder(['01/02/2026'], 'pt-BR')).toBe('dmy');
    expect(inferDateOrder([], 'en-GB')).toBe('dmy');
  });
  it('separadores de dia: hoje, ontem, dia da semana, numérica e por extenso', () => {
    const now = new Date(2026, 11, 7, 15, 0); // segunda-feira, 07/12/2026
    expect(parseDivider('HOJE', now, 'dmy')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(parseDivider('Today', now, 'mdy')).toEqual({ y: 2026, m: 12, d: 7 });
    expect(parseDivider('Ontem', now, 'dmy')).toEqual({ y: 2026, m: 12, d: 6 });
    expect(parseDivider('sexta-feira', now, 'dmy')).toEqual({ y: 2026, m: 12, d: 4 });
    expect(parseDivider('TERÇA-FEIRA', now, 'dmy')).toEqual({ y: 2026, m: 12, d: 1 });
    expect(parseDivider('Monday', now, 'mdy')).toEqual({ y: 2026, m: 11, d: 30 });
    expect(parseDivider('25/11/2026', now, 'dmy')).toEqual({ y: 2026, m: 11, d: 25 });
    expect(parseDivider('7 de dezembro de 2025', now, 'dmy')).toEqual({ y: 2025, m: 12, d: 7 });
    expect(parseDivider('December 7, 2025', now, 'mdy')).toEqual({ y: 2025, m: 12, d: 7 });
    expect(parseDivider('Ana entrou usando o link', now, 'dmy')).toBeNull();
  });
  it('limites do período em horário local', () => {
    expect(startOfDay('2026-12-07')!.getTime()).toBe(new Date(2026, 11, 7).getTime());
    expect(endOfDay('2026-12-07')!.getTime()).toBe(new Date(2026, 11, 8).getTime() - 1);
    expect(startOfDay('07/12/2026')).toBeNull();
  });
  it('ISO local com fuso', () => {
    const iso = localIso(new Date(2026, 11, 7, 14, 5));
    expect(iso).toMatch(/^2026-12-07T14:05:00[+-]\d\d:\d\d$/);
  });
});

describe('telefones', () => {
  it('reconhece e normaliza números exibidos', () => {
    expect(looksLikePhone('+55 11 98765-4321')).toBe(true);
    expect(normalizePhone('+55 11 98765-4321')).toBe('5511987654321');
    expect(normalizePhone('\u202a+1 (415) 555-0100\u202c')).toBe('14155550100');
  });
  it('não confunde nomes, horas e números curtos', () => {
    expect(looksLikePhone('Ana Souza')).toBe(false);
    expect(looksLikePhone('14:05')).toBe(false);
    expect(normalizePhone('12345')).toBe('');
    expect(normalizePhone('1234567890123456789')).toBe('');
  });
});
