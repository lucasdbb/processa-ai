import { describe, expect, it } from 'vitest';
import type { ChatHeader } from '../../src/export/html';
import { labelsFor } from '../../src/export/labels';
import { mdText, renderChatMd } from '../../src/export/markdown';
import { buildTimeline, fillAuthors } from '../../src/export/timeline';
import { msg, NOW } from './helpers';

// Conversa em Markdown. Dados inventados.
const L = labelsFor('pt-BR');
const at = (h: number, min: number, day = 7) => new Date(2026, 11, day, h, min).getTime();

function render(header: Partial<ChatHeader> = {}, kind: 'group' | 'individual' = 'group'): string {
  const tl = buildTimeline([
    msg({ order: 1, ts: at(9, 0, 6), author: 'Ana', text: 'Bom dia *time*\n# não é título\n> nem citação\n- nem lista\n1. nem número\n    nem código' }),
    msg({ order: 2, ts: at(9, 1, 6), fromMe: true, text: 'Combinado <b>sem HTML</b> & [link](x) &amp; `code` ~risco~ \\ barra' }),
    msg({ order: 3, ts: at(9, 2), author: 'Ana', type: 'image', text: 'Foto do documento', media: { status: 'saved', file: 'midias/2026-12-07_09-02-00-imagem-0001.jpg', mime: 'image/jpeg', bytes: 10 } }),
    msg({ order: 4, ts: at(9, 3), author: 'Bruno', type: 'video', media: { status: 'not-loaded', reason: 'too-large' } }),
    msg({ order: 5, ts: at(9, 4), author: 'Ana', type: 'document', media: { status: 'saved', file: 'midias/documento #1.pdf', name: 'contrato final.pdf', mime: 'application/pdf' } }),
    msg({ order: 6, ts: at(9, 5), author: 'Bruno', type: 'deleted', text: '' }),
    msg({ order: 7, ts: at(9, 6), kind: 'system', text: 'Ana adicionou alguém' }),
    msg({ order: 8, ts: at(9, 7), fromMe: true, text: 'Recebido', quoted: 'Ana\nSegue o contrato.', forwarded: true, edited: true }),
    msg({ order: 9, ts: at(9, 8), text: 'de quem não tem nome' }),
  ], { now: NOW, langHint: 'pt-BR', from: null, to: null });
  fillAuthors(tl.messages, kind, 'Ana Souza', false);
  const h: ChatHeader = { title: 'Família *Silva*', kind, phone: '', exportedAt: NOW, from: null, to: null, incomplete: false, total: 8, ...header };
  return [...renderChatMd(h, tl.messages, L, 'pt-BR')].join('');
}

describe('conversa em Markdown', () => {
  const md = render();

  it('título, tipo, data da exportação e um título por dia', () => {
    expect(md.startsWith('# Família \\*Silva\\*\n')).toBe(true);
    expect(md).toContain('Grupo  \nExportado em 07/12/2026');
    expect(md).toContain('· 8 mensagens');
    expect(md).toContain('## 06/12/2026');
    expect(md).toContain('## 07/12/2026');
    expect(md.indexOf('## 06/12/2026')).toBeLessThan(md.indexOf('## 07/12/2026'));
  });

  it('cada mensagem com hora e quem mandou (você, autor do grupo)', () => {
    expect(md).toContain('**09:00 · Ana**  \nBom dia');
    expect(md).toContain('**09:01 · Você**  \nCombinado');
  });

  it('texto sai literal: nada vira negrito, título, citação, lista, código, link ou HTML', () => {
    expect(md).toContain('Bom dia \\*time\\*  \n\\# não é título  \n\\> nem citação  \n\\- nem lista  \n1\\. nem número  \n    nem código');
    expect(md).toContain('Combinado \\<b>sem HTML\\</b> & \\[link\\](x) \\&amp; \\`code\\` \\~risco\\~ \\\\ barra');
    expect(md).not.toMatch(/(^|[^\\])<b>/);
  });

  it('mídias: imagem embutida, documento como link com o nome, a que faltou com o motivo', () => {
    expect(md).toContain('**09:02 · Ana**  \n![Imagem](midias/2026-12-07_09-02-00-imagem-0001.jpg)  \nFoto do documento');
    expect(md).toContain('[contrato final.pdf](midias/documento%20%231.pdf)');
    expect(md).toContain('*Vídeo: grande demais para o .zip (mais de 256 MB)*');
  });

  it('apagada, aviso do grupo, resposta, encaminhada e editada', () => {
    expect(md).toContain('**09:05 · Bruno**  \n*Mensagem apagada*');
    expect(md).toContain('*Ana adicionou alguém*');
    expect(md).toContain('**09:07 · Você** *(encaminhada, editada)*\n\n> *Resposta a*  \n> Ana  \n> Segue o contrato.\n\nRecebido');
  });

  it('grupo: autor sem nome aparece como desconhecido; individual: o nome da conversa', () => {
    expect(md).toContain('**09:08 · Contato sem nome**');
    expect(render({ kind: 'individual', title: 'Ana Souza' }, 'individual')).toContain('**09:08 · Ana Souza**');
  });

  it('aviso de incompleta no topo e rodapé com o aviso de independência', () => {
    expect(render({ incomplete: true })).toContain('> **Esta conversa está incompleta: o motivo está no relatório da exportação.**');
    expect(md).not.toContain('incompleta');
    expect(md.trimEnd().endsWith('Extensão independente, sem vínculo com o WhatsApp ou com a Meta.*')).toBe(true);
  });

  it('mdText: escapa só o necessário', () => {
    expect(mdText('R$ 1.500,00 à vista')).toBe('R$ 1.500,00 à vista');
    expect(mdText('a_b')).toBe('a\\_b');
    expect(mdText('linha 1\nlinha 2')).toBe('linha 1  \nlinha 2');
    expect(mdText('---')).toBe('\\---');
    expect(mdText('2026. foi bom')).toBe('2026\\. foi bom');
  });
});
