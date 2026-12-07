// Nomes de arquivos e pastas seguros para Windows, macOS e Linux. O nome da
// conversa vem da tela do WhatsApp e pode ter qualquer caractere: aqui ele vira um
// nome que não sai da pasta do .zip, não é reservado no Windows e não repete.

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export function safeName(input: string, fallback = 'conversa', max = 80): string {
  let s = String(input || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!s || /^_+$/.test(s)) s = fallback;
  if (RESERVED.test(s)) s = `_${s}`;
  // Corta por caracteres (não no meio de um emoji)
  const chars = Array.from(s);
  // depois de cortar, tira de novo ponto e espaço do fim (o Windows os remove e
  // duas pastas poderiam virar uma só)
  if (chars.length > max) s = chars.slice(0, max).join('').replace(/[.\s]+$/g, '');
  return s || fallback;
}

/** Garante nomes únicos (sem diferenciar maiúsculas): "Ana", "Ana (2)", "Ana (3)". */
export class UniqueNames {
  private used = new Set<string>();

  take(name: string): string {
    let candidate = name;
    let n = 2;
    while (this.used.has(candidate.toLowerCase())) candidate = `${name} (${n++})`;
    this.used.add(candidate.toLowerCase());
    return candidate;
  }
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/quicktime': 'mov',
  'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav',
  'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
};

export function extensionFor(mime: string, fallback = 'bin'): string {
  const base = String(mime || '').split(';')[0].trim().toLowerCase();
  return EXT[base] || fallback;
}

/** Nome do .zip: "backup-chats-2026-12-07_15-30.zip". */
export function zipName(prefix: string, date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}.zip`;
}
