// robots.txt (RFC 9309, https://www.rfc-editor.org/rfc/rfc9309). Puro, roda em Node nos testes.
//
// Duas coisas saem daqui:
//   - as linhas "Sitemap:" (valem para o arquivo todo, fora dos grupos);
//   - as regras Allow/Disallow do grupo "User-agent: *", usadas SÓ no rastreio
//     automático (a extensão segue links sozinha, que é o caso do robots.txt). A lista
//     que o usuário escolhe pode ter qualquer página: ele abre uma por uma, como faria à mão.
//
// Casamento (RFC 9309, 2.2.2): a regra mais longa que casa vence; empate entre Allow e
// Disallow fica com Allow; "*" casa qualquer sequência e "$" no fim prende ao final.

export interface RobotsRule {
  allow: boolean;
  pattern: string;
  re: RegExp;
}

export interface Robots {
  sitemaps: string[];
  /** Regras dos grupos "User-agent: *" (todos juntos, como manda a RFC). */
  rules: RobotsRule[];
}

/** Sem robots.txt (404 e afins): tudo liberado. */
export const ROBOTS_ALLOW_ALL: Robots = { sitemaps: [], rules: [] };
/** robots.txt inacessível (5xx, 429 ou erro de rede): a RFC manda assumir "tudo proibido". */
export const ROBOTS_DISALLOW_ALL: Robots = { sitemaps: [], rules: [{ allow: false, pattern: '/', re: /^\// }] };

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const src = body
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${src}${anchored ? '$' : ''}`);
}

export function parseRobots(text: string, robotsUrl: string): Robots {
  const sitemaps: string[] = [];
  const rules: RobotsRule[] = [];
  // grupo atual: agentes declarados e se já apareceu alguma regra (outra linha
  // user-agent depois de uma regra abre um grupo novo)
  let agents: string[] = [];
  let sawRule = false;
  for (const rawLine of String(text || '').split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'sitemap') {
      try {
        const u = new URL(value, robotsUrl).href;
        if (!sitemaps.includes(u)) sitemaps.push(u);
      } catch {
        // URL inválida: ignora
      }
      continue;
    }
    if (field === 'user-agent') {
      if (sawRule) {
        agents = [];
        sawRule = false;
      }
      agents.push(value.toLowerCase());
      continue;
    }
    if (field === 'allow' || field === 'disallow') {
      sawRule = true;
      // regra fora de grupo, ou de outro robô: não é para nós
      if (!agents.includes('*')) continue;
      // "Disallow:" vazio não proíbe nada
      if (!value) continue;
      const pattern = value.startsWith('/') || value.startsWith('*') ? value : `/${value}`;
      rules.push({ allow: field === 'allow', pattern, re: patternToRegExp(pattern) });
    }
  }
  return { sitemaps, rules };
}

/** O rastreio pode ler este caminho (com a busca, ex.: "/a?b=1")? */
export function robotsAllows(robots: Robots, pathAndQuery: string): boolean {
  if (pathAndQuery === '/robots.txt') return true;
  let best: RobotsRule | null = null;
  for (const r of robots.rules) {
    if (!r.re.test(pathAndQuery)) continue;
    if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow && !best.allow)) best = r;
  }
  return !best || best.allow;
}
