// zip-mini.mjs — escreve e lê .zip sem dependências (Node 18+). Faz o bastante para o
// pacote da Chrome Web Store:
//   - deflate (ou "store" quando não compensa);
//   - nomes UTF-8;
//   - data fixa, para o mesmo conteúdo gerar o mesmo .zip;
//   - conferência de tamanho e CRC na leitura.
// Não faz ZIP64: cada arquivo e o pacote inteiro precisam ficar abaixo de 4 GB, e o
// pacote abaixo de 65.535 arquivos.

import zlib from 'node:zlib';

const TABELA = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dataDos(d) {
  return {
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    dia: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Monta um .zip na memória.
 * @param {{nome: string, dados: Buffer}[]} entradas  caminhos com "/" e sem "/" no começo
 * @param {{data?: Date}} [opcoes]  data gravada em todos os arquivos (padrão: 01/01/2000)
 * @returns {Buffer}
 */
export function escreverZip(entradas, { data = new Date(2000, 0, 1, 0, 0, 0) } = {}) {
  if (entradas.length > 0xffff) throw new Error('mais de 65.535 arquivos: este escritor não faz ZIP64');
  const { hora, dia } = dataDos(data);
  const partes = [];
  const central = [];
  let offset = 0;
  for (const e of entradas) {
    if (!e.nome || e.nome.startsWith('/') || e.nome.split('/').includes('..')) throw new Error(`nome inválido no zip: ${e.nome}`);
    if (e.dados.length >= 0xffffffff) throw new Error(`${e.nome} passa de 4 GB: este escritor não faz ZIP64`);
    const nome = Buffer.from(e.nome, 'utf8');
    const flags = /[^\x00-\x7f]/.test(e.nome) ? 0x0800 : 0; // bit 11: nome em UTF-8
    const crc = crc32(e.dados);
    const comprimido = zlib.deflateRawSync(e.dados, { level: 9 });
    const deflate = comprimido.length < e.dados.length;
    const corpo = deflate ? comprimido : e.dados;
    const metodo = deflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(metodo, 8);
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(corpo.length, 18);
    local.writeUInt32LE(e.dados.length, 22);
    local.writeUInt16LE(nome.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nome, corpo);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(0x031e, 4); // feito em Unix, versão 3.0 (para as permissões abaixo valerem)
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(flags, 8);
    c.writeUInt16LE(metodo, 10);
    c.writeUInt16LE(hora, 12);
    c.writeUInt16LE(dia, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(corpo.length, 20);
    c.writeUInt32LE(e.dados.length, 24);
    c.writeUInt16LE(nome.length, 28);
    c.writeUInt16LE(0, 30);
    c.writeUInt16LE(0, 32);
    c.writeUInt16LE(0, 34);
    c.writeUInt16LE(0, 36);
    c.writeUInt32LE((0o100644 << 16) >>> 0, 38); // arquivo comum, rw-r--r--
    c.writeUInt32LE(offset, 42);
    central.push(c, nome);
    offset += local.length + nome.length + corpo.length;
    if (offset >= 0xffffffff) throw new Error('o pacote passa de 4 GB: este escritor não faz ZIP64');
  }
  const tamanhoCentral = central.reduce((s, b) => s + b.length, 0);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(tamanhoCentral, 12);
  fim.writeUInt32LE(offset, 16);
  return Buffer.concat([...partes, ...central, fim]);
}

/**
 * Lê um .zip inteiro e confere tamanho e CRC de cada arquivo.
 * @param {Buffer} buf
 * @returns {{nome: string, dados?: Buffer, pasta?: boolean}[]}
 */
export function lerZip(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  if (fim < 0) throw new Error('não parece um .zip (fim do diretório central não encontrado)');
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  if (total === 0xffff || p === 0xffffffff) throw new Error('.zip em ZIP64: não suportado por este leitor');
  const saida = [];
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('diretório central corrompido');
    const flags = buf.readUInt16LE(p + 8);
    const metodo = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const comprimido = buf.readUInt32LE(p + 20);
    const tamanho = buf.readUInt32LE(p + 24);
    const ln = buf.readUInt16LE(p + 28);
    const lx = buf.readUInt16LE(p + 30);
    const lc = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + ln).toString(flags & 0x0800 ? 'utf8' : 'latin1');
    p += 46 + ln + lx + lc;
    if (flags & 0x1) throw new Error(`${nome}: arquivo criptografado`);
    if (nome.endsWith('/')) {
      saida.push({ nome, pasta: true });
      continue;
    }
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`${nome}: cabeçalho local corrompido`);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const corpo = buf.subarray(inicio, inicio + comprimido);
    let dados;
    if (metodo === 0) dados = Buffer.from(corpo);
    else if (metodo === 8) dados = zlib.inflateRawSync(corpo);
    else throw new Error(`${nome}: método de compressão ${metodo} não suportado`);
    if (dados.length !== tamanho) throw new Error(`${nome}: tem ${dados.length} bytes, o zip diz ${tamanho}`);
    if (crc32(dados) !== crc) throw new Error(`${nome}: CRC não confere (arquivo corrompido)`);
    saida.push({ nome, dados });
  }
  return saida;
}
