// Montagem do .zip em fluxo (fflate): cada arquivo entra em pedaços e sai direto
// para a camada de saída (ByteSink), sem juntar o .zip inteiro na memória.
//
// O fflate processa os arquivos do .zip em ordem; por isso este escritor só deixa
// um arquivo aberto por vez.

import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { ByteSink } from '../output/sink';

const encoder = new TextEncoder();

export interface ZipEntryStream {
  push(chunk: Uint8Array): void;
  end(): void;
}

export class ZipWriter {
  private zip: Zip;
  private open: string | null = null;
  private done: Promise<void>;
  private failed: Error | null = null;
  private resolveDone!: () => void;
  private rejectDone!: (err: Error) => void;
  readonly paths = new Set<string>();
  bytesIn = 0;

  constructor(private sink: ByteSink) {
    this.done = new Promise<void>((resolve, reject) => {
      this.resolveDone = resolve;
      this.rejectDone = reject;
    });
    this.zip = new Zip((err, chunk, final) => {
      if (err) {
        this.failed = err;
        this.rejectDone(err);
        return;
      }
      if (chunk && chunk.length) this.sink.write(chunk);
      if (final) this.resolveDone();
    });
  }

  private check(path: string): void {
    if (this.failed) throw this.failed;
    if (this.open) throw new Error(`zip: "${this.open}" ainda está aberto`);
    if (!path || path.startsWith('/') || path.split('/').some((p) => p === '..' || p === '')) throw new Error(`zip: caminho inválido "${path}"`);
    if (this.paths.has(path)) throw new Error(`zip: caminho repetido "${path}"`);
    this.paths.add(path);
  }

  /** Abre um arquivo para receber pedaços. `compress` false para mídias (já comprimidas). */
  begin(path: string, compress: boolean, mtime = new Date()): ZipEntryStream {
    this.check(path);
    const file = compress ? new ZipDeflate(path, { level: 6 }) : new ZipPassThrough(path);
    file.mtime = mtime;
    this.zip.add(file);
    this.open = path;
    let ended = false;
    return {
      push: (chunk: Uint8Array) => {
        if (ended) throw new Error(`zip: "${path}" já foi fechado`);
        this.bytesIn += chunk.length;
        file.push(chunk, false);
      },
      end: () => {
        if (ended) return;
        ended = true;
        file.push(new Uint8Array(0), true);
        this.open = null;
      },
    };
  }

  addBytes(path: string, data: Uint8Array, compress: boolean): void {
    const entry = this.begin(path, compress);
    entry.push(data);
    entry.end();
  }

  /** Texto (string ou gerador de pedaços), sempre comprimido. */
  addText(path: string, content: string | Iterable<string>): void {
    const entry = this.begin(path, true);
    if (typeof content === 'string') {
      entry.push(encoder.encode(content));
    } else {
      for (const part of content) entry.push(encoder.encode(part));
    }
    entry.end();
  }

  get openPath(): string | null {
    return this.open;
  }

  /** Fecha o .zip. */
  async finish(): Promise<void> {
    if (this.failed) throw this.failed;
    if (this.open) throw new Error(`zip: "${this.open}" ainda está aberto`);
    this.zip.end();
    await this.done;
  }
}
