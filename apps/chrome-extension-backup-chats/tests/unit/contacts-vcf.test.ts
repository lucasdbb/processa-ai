import { describe, expect, it } from 'vitest';
import { mergeContacts, sourceKindOf } from '../../src/export/contacts';
import { labelsFor } from '../../src/export/labels';
import { contactsVcf, foldLine, vcardEscape } from '../../src/export/tables';

const L = labelsFor('pt-BR');

describe('junção de contatos repetidos', () => {
  const raw = [
    { name: '~Bia', phone: '5511911112222', source: 'Vôlei', sourceKind: 'group' as const, role: 'member' as const },
    { name: 'Beatriz Lima', phone: '5511911112222', source: 'Beatriz Lima', sourceKind: 'individual' as const, role: '' as const },
    { name: '~Bia', phone: '55 (11) 91111-2222', source: 'Família', sourceKind: 'group' as const, role: 'admin' as const },
    { name: '~Bia', phone: '5511911112222', source: 'Vôlei', sourceKind: 'group' as const, role: 'admin' as const },
    { name: 'Zé', phone: '', source: 'Vôlei', sourceKind: 'group' as const, role: 'member' as const },
    { name: 'Zé', phone: '', source: 'Família', sourceKind: 'group' as const, role: 'member' as const },
    { name: '', phone: '', source: 'Vôlei', sourceKind: 'group' as const, role: 'member' as const },
  ];
  const merged = mergeContacts(raw);

  it('o mesmo telefone vira um contato só, com todas as origens', () => {
    const bia = merged.filter((c) => c.phone === '5511911112222');
    expect(bia).toHaveLength(1);
    expect(bia[0].sources.map((s) => s.chat)).toEqual(['Vôlei', 'Beatriz Lima', 'Família']);
    expect(sourceKindOf(bia[0])).toBe('both');
  });
  it('prefere o nome salvo (da conversa individual) ao nome do perfil', () => {
    expect(merged.find((c) => c.phone === '5511911112222')!.name).toBe('Beatriz Lima');
  });
  it('admin em qualquer leitura do mesmo grupo prevalece', () => {
    const volei = merged.find((c) => c.phone === '5511911112222')!.sources.find((s) => s.chat === 'Vôlei')!;
    expect(volei.role).toBe('admin');
  });
  it('sem telefone, nomes iguais em grupos diferentes não são juntados', () => {
    expect(merged.filter((c) => c.name === 'Zé')).toHaveLength(2);
  });
  it('linha vazia (sem nome e sem telefone) é descartada', () => {
    expect(merged.every((c) => c.name || c.phone)).toBe(true);
    expect(merged).toHaveLength(3);
  });
});

describe('vCard 3.0', () => {
  const contacts = mergeContacts([
    { name: 'Ana; Souza, \\ "Dra."', phone: '5511987654321', source: 'Escritório', sourceKind: 'group', role: 'admin' },
    { name: '', phone: '14155550100', source: 'John', sourceKind: 'individual', role: '' },
    { name: 'Sem Número', phone: '', source: 'Escritório', sourceKind: 'group', role: 'member' },
  ]);
  const { text, written, skipped } = contactsVcf(contacts, L);

  it('estrutura, versão 3.0 e quebras CRLF', () => {
    expect(written).toBe(2);
    expect(skipped).toBe(1);
    expect(text.match(/BEGIN:VCARD\r\nVERSION:3.0\r\n/g)).toHaveLength(2);
    expect(text.match(/END:VCARD\r\n/g)).toHaveLength(2);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });
  it('escapa vírgula, ponto e vírgula, barra invertida e quebra de linha', () => {
    expect(vcardEscape('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    expect(text).toContain('FN:Ana\\; Souza\\, \\\\ "Dra."');
    expect(text).toContain('TEL;TYPE=CELL:+5511987654321');
  });
  it('sem nome, usa o telefone como nome', () => {
    expect(text).toContain('FN:+14155550100');
  });
  it('origem e função na nota', () => {
    expect(text).toContain('NOTE:Conversas de origem: Escritório (admin)');
  });
  it('dobra linhas longas em 75 octetos sem partir caracteres UTF-8', () => {
    const line = `NOTE:${'ação '.repeat(40)}`;
    const folded = foldLine(line);
    const enc = new TextEncoder();
    for (const part of folded.split('\r\n')) expect(enc.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split('\r\n').slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
    expect(foldLine('FN:curto')).toBe('FN:curto');
  });
});
