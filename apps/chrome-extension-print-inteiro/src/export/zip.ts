// ZIP em fluxo (fflate) dividido em volumes. Puro, testado em Node.
//
// - PNG e JPEG já são comprimidos: entram "guardados" (sem recomprimir), o que é rápido
//   e não muda o tamanho. O index.csv entra comprimido.
// - Os pedaços saem para o coletor à medida que os arquivos entram: nada de montar o
//   ZIP inteiro na memória.
// - O escritor do fflate 0.8.3 grava tamanhos e posições em 32 bits (sem ZIP64): um
//   volume não pode passar de 4 GiB. Antes de cada página, se ela não couber no volume
//   atual, o volume é fechado e outro começa (cada um com o seu index.csv).

import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';

/** Margem abaixo de 4 GiB (2^32 bytes) para cabeçalhos e diretório central. */
export const ZIP_VOLUME_LIMIT = 3_900_000_000;

export interface ZipFile {
  name: string;
  data: Uint8Array;
  compress: boolean;
  mtime?: Date;
}

/** Cabeçalho local + descritor + entrada no diretório central, com folga. */
const overhead = (name: string) => 30 + 16 + 46 + 2 * name.length + 64;

export class ZipStream {
  private zip: Zip;
  private error: Error | null = null;
  private finished = false;
  /** Bytes já emitidos. */
  bytes = 0;
  /** Bytes reservados para o diretório central (cresce a cada arquivo). */
  pending = 22;
  files = 0;

  constructor(onChunk: (chunk: Uint8Array) => void) {
    this.zip = new Zip((err, chunk, final) => {
      if (err) {
        this.error = err;
        return;
      }
      this.bytes += chunk.length;
      onChunk(chunk);
      if (final) this.finished = true;
    });
  }

  add(f: ZipFile): void {
    if (this.error) throw this.error;
    const entry = f.compress ? new ZipDeflate(f.name, { level: 6 }) : new ZipPassThrough(f.name);
    entry.mtime = f.mtime ?? new Date();
    this.zip.add(entry);
    entry.push(f.data, true);
    if (this.error) throw this.error;
    this.files++;
    this.pending += 46 + f.name.length;
  }

  /** Tamanho final previsto (emitido + diretório central). */
  get size(): number {
    return this.bytes + this.pending;
  }

  end(): void {
    this.zip.end();
    if (this.error) throw this.error;
    if (!this.finished) throw new Error('zip-incompleto');
  }
}

export interface ZipVolumeHooks {
  /** Começo de um volume (1, 2...): devolve para onde vão os pedaços. */
  open(volume: number): (chunk: Uint8Array) => void;
  /** Arquivos para pôr no fim do volume (ex.: index.csv), antes de fechá-lo. */
  close(volume: number): ZipFile[];
  /** Volume terminado. */
  closed(volume: number): void;
}

export class ZipVolumes {
  private current: ZipStream | null = null;
  private volume = 0;

  constructor(
    private hooks: ZipVolumeHooks,
    private limit = ZIP_VOLUME_LIMIT,
  ) {}

  /** Volume atual (abre o primeiro, se preciso). */
  get index(): number {
    return this.volume;
  }

  private open() {
    this.volume++;
    this.current = new ZipStream(this.hooks.open(this.volume));
  }

  private closeCurrent() {
    if (!this.current) return;
    for (const f of this.hooks.close(this.volume)) this.current.add(f);
    this.current.end();
    this.hooks.closed(this.volume);
    this.current = null;
  }

  /**
   * Garante espaço para os arquivos de uma página (todos no mesmo volume). Se não
   * couberem no volume atual, e ele já tiver algo, fecha e abre outro. Devolve o volume.
   */
  reserve(files: Array<{ name: string; bytes: number }>, tail = 1024 * 1024): number {
    const need = files.reduce((s, f) => s + f.bytes + overhead(f.name), 0);
    if (!this.current) this.open();
    else if (this.current.files > 0 && this.current.size + need + tail > this.limit) {
      this.closeCurrent();
      this.open();
    }
    return this.volume;
  }

  add(f: ZipFile): void {
    if (!this.current) this.open();
    this.current!.add(f);
  }

  /** Fecha o último volume. Devolve quantos volumes saíram. */
  finish(): number {
    if (!this.current) this.open();
    this.closeCurrent();
    return this.volume;
  }
}

/**
 * Junta os pedaços num Blob sem segurar milhares de pedaços soltos: a cada ~16 MB vira
 * um Blob intermediário (o Chrome pode guardar Blobs grandes em disco).
 */
export class BlobCollector {
  private parts: Blob[] = [];
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  size = 0;

  constructor(private flushAt = 16 * 1024 * 1024) {}

  push = (chunk: Uint8Array): void => {
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    this.size += chunk.length;
    if (this.pendingBytes >= this.flushAt) this.flush();
  };

  private flush() {
    if (!this.pending.length) return;
    this.parts.push(new Blob(this.pending as BlobPart[]));
    this.pending = [];
    this.pendingBytes = 0;
  }

  blob(type: string): Blob {
    this.flush();
    return new Blob(this.parts, { type });
  }
}
