// Aviso discreto na própria aba do WhatsApp durante a exportação ("mantenha esta
// aba aberta"). Fica num Shadow DOM, não recebe cliques e não mexe na página.

let host: HTMLElement | null = null;
let label: HTMLElement | null = null;

const CSS = `
:host{all:initial}
.b{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;
  display:flex;align-items:center;gap:10px;max-width:min(560px,calc(100vw - 32px));padding:10px 16px;border-radius:999px;
  background:rgba(5,11,17,.92);border:1px solid rgba(0,240,255,.35);box-shadow:0 0 24px rgba(0,240,255,.18);
  color:#F8FAFC;font:500 13px/1.35 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.d{width:8px;height:8px;border-radius:50%;background:#00F0FF;box-shadow:0 0 8px #00F0FF;flex:none}
.p .d{background:#FCD34D;box-shadow:0 0 8px #FCD34D}
@media (prefers-reduced-motion:no-preference){.d{animation:k 1.6s ease-in-out infinite}}
@keyframes k{50%{opacity:.35}}
`;

export function showBanner(text: string, paused = false): void {
  if (!host) {
    host = document.createElement('div');
    host.setAttribute('data-backup-chats', 'banner');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const box = document.createElement('div');
    box.className = 'b';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    const dot = document.createElement('span');
    dot.className = 'd';
    label = document.createElement('span');
    box.append(dot, label);
    root.append(style, box);
    document.documentElement.appendChild(host);
  }
  const box = label!.parentElement!;
  box.classList.toggle('p', paused);
  if (label!.textContent !== text) label!.textContent = text;
}

export function hideBanner(): void {
  host?.remove();
  host = null;
  label = null;
}
