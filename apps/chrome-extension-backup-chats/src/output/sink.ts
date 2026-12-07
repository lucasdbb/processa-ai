// Camada de saída. A exportação (src/export) só conhece ByteSink: recebe os bytes
// do .zip em pedaços. Na v1 eles viram um Blob local, que o service worker entrega
// com chrome.downloads. Na fase 2, outro ByteSink pode enviar os pedaços para a
// nuvem sem mudar nada na exportação.

export interface ByteSink {
  write(chunk: Uint8Array): void;
}

/**
 * Junta os pedaços em Blobs de ~8 MB. Um Blob pronto sai da memória do script: o
 * Chrome guarda o conteúdo no armazenamento de blobs do navegador (e em disco,
 * se for grande).
 */
export class BlobSink implements ByteSink {
  private parts: Uint8Array[] = [];
  private partBytes = 0;
  private blobs: Blob[] = [];
  bytes = 0;

  constructor(private flushAt = 8 * 1024 * 1024) {}

  write(chunk: Uint8Array): void {
    // o fflate pode reaproveitar o buffer: copia antes de guardar
    this.parts.push(chunk.slice());
    this.partBytes += chunk.length;
    this.bytes += chunk.length;
    if (this.partBytes >= this.flushAt) this.flush();
  }

  private flush(): void {
    if (!this.parts.length) return;
    this.blobs.push(new Blob(this.parts as BlobPart[]));
    this.parts = [];
    this.partBytes = 0;
  }

  toBlob(type = 'application/zip'): Blob {
    this.flush();
    return new Blob(this.blobs, { type });
  }
}
