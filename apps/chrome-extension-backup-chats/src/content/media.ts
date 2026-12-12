// Mídias: o arquivo vem da própria tela (URL blob: que o WhatsApp Web criou ao
// mostrar a imagem, o vídeo ou o áudio). Nenhuma requisição aos servidores.

export const MAX_MEDIA_BYTES = 256 * 1024 * 1024;

/** Lê um blob: da página. Falha (mídia revogada, expirada) → null. */
export async function fetchBlob(url: string, timeoutMs = 20000): Promise<Blob | null> {
  if (!/^blob:/.test(url)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size ? blob : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Reserva para imagens: desenha a imagem já exibida num canvas. */
export async function imageFromElement(img: HTMLImageElement): Promise<Blob | null> {
  try {
    if (!img.complete || !img.naturalWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92));
  } catch {
    return null;
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
