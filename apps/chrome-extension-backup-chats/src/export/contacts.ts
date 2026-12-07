// Junta os contatos lidos de várias conversas: o mesmo telefone vira uma linha só,
// com todas as conversas de origem e a função em cada grupo.

import type { MemberRole, RawContact } from '../shared/types';

export interface ContactSource {
  chat: string;
  kind: 'individual' | 'group';
  role: MemberRole | '';
}

export interface Contact {
  name: string;
  /** Só dígitos com código do país; '' quando a tela não mostrou o número. */
  phone: string;
  sources: ContactSource[];
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Nome vindo de conversa individual (o nome salvo na agenda) vale mais que o de grupo. */
function better(current: string, candidate: string, candidateFromIndividual: boolean, currentFromIndividual: boolean): boolean {
  if (!candidate) return false;
  if (!current) return true;
  return candidateFromIndividual && !currentFromIndividual;
}

export function mergeContacts(raw: RawContact[]): Contact[] {
  const byKey = new Map<string, Contact & { nameFromIndividual: boolean }>();
  for (const r of raw) {
    const phone = String(r.phone || '').replace(/\D/g, '');
    const name = String(r.name || '').trim();
    if (!phone && !name) continue;
    // Sem telefone não dá para saber se dois nomes iguais são a mesma pessoa:
    // junta só dentro da mesma conversa.
    const key = phone ? `tel:${phone}` : `nome:${fold(name)}|${fold(r.source)}`;
    let c = byKey.get(key);
    if (!c) {
      c = { name: '', phone, sources: [], nameFromIndividual: false };
      byKey.set(key, c);
    }
    const fromIndividual = r.sourceKind === 'individual';
    if (better(c.name, name, fromIndividual, c.nameFromIndividual)) {
      c.name = name;
      c.nameFromIndividual = fromIndividual;
    }
    const existing = c.sources.find((s) => s.chat === r.source && s.kind === r.sourceKind);
    if (existing) {
      if (r.role === 'admin') existing.role = 'admin';
      else if (!existing.role && r.role) existing.role = r.role;
    } else {
      c.sources.push({ chat: r.source, kind: r.sourceKind, role: r.role });
    }
  }
  const list = [...byKey.values()].map(({ nameFromIndividual, ...c }) => c);
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return list.sort((a, b) => collator.compare(a.name || a.phone, b.name || b.phone));
}

export function sourceKindOf(c: Contact): 'individual' | 'group' | 'both' {
  const kinds = new Set(c.sources.map((s) => s.kind));
  return kinds.size > 1 ? 'both' : kinds.has('group') ? 'group' : 'individual';
}
