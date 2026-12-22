// The host wrappers: thin plugins that launch `dig mcp` from this checkout, generated from the sources and never
// edited by hand. plugins/chatgpt is a ChatGPT/Codex plugin (manifest, pointer, a copy of skills/ with each method's
// agents/openai.yaml, and the icons those name), since ChatGPT does not yet read methods from a local server;
// plugins/claude is a Claude Code plugin with the pointer only, since Claude Code shows the service's prompts;
// plugins/antigravity is an Antigravity plugin (plugin.json, mcp_config.json, logo, and a copy of skills/ with
// disable-model-invocation on source methods). Claude and Codex marketplace files sit at plugins/. The pointer holds
// this checkout's absolute path, so plugins/ is not tracked.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, sourceSkills } from '../src/sources/index.ts';
import { GLYPHS, glyphFor, tileSvg } from '../src/glyphs.ts';
import { VERSION } from '../src/version.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const at = path => join(ROOT, path);
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const MARKETPLACE = 'dig-local';
const BRAND = '#2d68aa';
// What each host shows for Dig. The wrappers are the only host manifests: these fields are their source.
const AUTHOR = { name: 'Jon Page' };
const REPOSITORY = 'https://github.com/jonpage0/dig';
const DESCRIPTION = 'Research with saved evidence, from a single lookup to a verified deep dive across sources.';
const PROMPTS = ['Research this question with Dig and keep the original evidence.', 'What have I already researched about this topic in Dig?', 'Set up Dig\'s research sources.'];
const MANIFEST = { name: 'dig', description: DESCRIPTION, author: AUTHOR, homepage: REPOSITORY, repository: REPOSITORY, license: 'MIT' };
const CODEX = {
  ...MANIFEST, skills: './skills/', mcpServers: './.mcp.json',
  interface: {
    displayName: 'Dig', shortDescription: 'Research, retained.',
    longDescription: 'Research documents, repositories, papers, social platforms, commerce and prediction markets. Ask for a deep dive to follow leads across sources and check the conclusions. Use dedicated workflows for product sourcing, visual inspiration and X investigations. Keep original responses and reports in a local evidence library.',
    developerName: AUTHOR.name, category: 'Research', capabilities: ['Read', 'Write', 'Interactive'],
    logo: './assets/logo.png', logoDark: './assets/logo-dark.png', composerIcon: './assets/icon.png', brandColor: BRAND, defaultPrompt: PROMPTS,
  },
  extensions: { 'com.openai': { onboardingSkill: './skills/setup/SKILL.md' } },
};
const CLAUDE = { ...MANIFEST, keywords: ['research', 'evidence', 'mcp'] };
const ANTIGRAVITY = {
  $schema: 'https://antigravity.google/schemas/v1/plugin.json',
  name: 'dig',
  displayName: 'Dig',
  description: DESCRIPTION,
  version: VERSION,
  logo: 'assets/logo.png',
  suggestedPrompts: PROMPTS,
  author: AUTHOR,
  homepage: REPOSITORY,
  repository: REPOSITORY,
  license: 'MIT',
  keywords: ['research', 'evidence', 'mcp'],
};
// The core methods every installation has take their glyph here; a source's methods take theirs from the glyph table.
const OWN_GLYPHS = { dig: 'shovel', library: 'library-big', setup: 'sliders-horizontal', sourcing: 'scan-search',
  inspiration: 'camera', 'deep-research': 'waypoints', 'commerce-deep-dive': 'shopping-cart', 'x-deep-dive': 'radar' };

async function files(dir) {
  const out = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await files(path)); else if (entry.isFile()) out.push(path);
  }
  return out;
}
const frontMatter = text => Object.fromEntries((/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '').split(/\r?\n/).map(line => /^([a-z-]+):\s*(.*)$/.exec(line)).filter(Boolean).map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')]));
const shorten = (text, max = 72) => { const sentence = text.split(/(?<=\.)\s/)[0].replace(/\.$/, ''); if (sentence.length <= max) return sentence; const cut = sentence.slice(0, max - 1).replace(/[\s,;:]+\S*$/, ''); return `${cut}…`; };

/** The catalog entry a method belongs to, as the service's methods module reads it; null for core methods. */
const owner = new Map(SOURCES.flatMap(s => [...sourceSkills(s), ...(s.helpers ?? []), ...(s.helperSkill ? [s.helperSkill] : [])].map(name => [name, s])));
const label = name => {
  const m = owner.get(name);
  if (!m) {
    if (name === 'dig') return null;
    return (name[0].toUpperCase() + name.slice(1)).replaceAll('-', ' ');
  }
  return name === m.id || name === m.helperSkill ? m.label : `${m.label} ${name.startsWith(`${m.id}-`) ? name.slice(m.id.length + 1).replaceAll('-', ' ') : name.replaceAll('-', ' ')}`;
};
const glyph = name => OWN_GLYPHS[name] ?? glyphFor(owner.get(name)?.id, name);

const isImplicit = name => { const m = owner.get(name); return !m || m.kind === 'tool'; };
function antigravitySkill(name, text) {
  if (isImplicit(name)) return text;
  if (!/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.test(text)) throw new Error(`skills/${name}/SKILL.md has no YAML frontmatter`);
  return text.replace(/^(---\r?\n[\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/, '$1$2disable-model-invocation: true$2$3');
}

/**
 * agents/openai.yaml for one method: its display name, short description and icon, generated from the method and the
 * glyph table. A source's methods are reached through the dig method's routing or by name, never implicitly; the
 * core methods, and the shared tools' helpers, a person may run directly.
 */
function openaiYaml(name, description, prompts) {
  const m = owner.get(name); const icon = `../../assets/skills/${glyph(name)}.svg`;
  const short = m && name === m.id ? m.description : shorten(description);
  const prompt = {
    dig: prompts[0], library: prompts[1], setup: prompts[2],
    sourcing: 'Use $dig:sourcing to trace this product to its supplier, compare delivered costs and check better alternatives.',
    inspiration: 'Use $dig:inspiration to find visual references for this, look at each one and say what to borrow.',
    'deep-research': 'Use $dig:deep-research to investigate this question, follow missing evidence and independently check the conclusion.',
    'commerce-deep-dive': 'Use $dig:commerce-deep-dive to trace the maker, compare buying routes and verify the exact options.',
    'x-deep-dive': 'Use $dig:x-deep-dive to trace this claim on X, find original evidence and check what actually happened.',
  }[name] ?? `Use $dig:${name} for this question.`;
  const implicit = isImplicit(name);
  return ['interface:', `  display_name: ${JSON.stringify(label(name) ? `Dig · ${label(name)}` : 'Dig')}`, `  short_description: ${JSON.stringify(short)}`, `  icon_small: ${JSON.stringify(icon)}`, `  icon_large: ${JSON.stringify(icon)}`, `  brand_color: ${JSON.stringify(BRAND)}`, `  default_prompt: ${JSON.stringify(prompt)}`,
    ...(implicit ? [] : ['policy:', `  # Reached through the dig method's source_info routing or an explicit $dig:${name} mention.`, '  allow_implicit_invocation: false']), ''].join('\n');
}

/** Every generated file, by its path under the repository, with its exact contents. */
export async function wrapperFiles() {
  const out = new Map();
  const launch = { command: 'node', args: [at('dist/dig.mjs'), 'mcp'] };

  // Marketplaces, one per host, each naming its wrapper.
  out.set('plugins/.claude-plugin/marketplace.json', json({ name: MARKETPLACE, owner: AUTHOR, metadata: { description: 'Dig: source-specific research with a retained-evidence library. Runs the local Dig service from this checkout.' }, plugins: [{ name: 'dig', source: './claude', description: DESCRIPTION, category: 'research' }] }));
  out.set('plugins/.agents/plugins/marketplace.json', json({ name: MARKETPLACE, interface: { displayName: 'Dig (local service)' }, plugins: [{ name: 'dig', source: { source: 'local', path: './chatgpt' }, policy: { installation: 'AVAILABLE', authentication: 'ON_USE' }, category: 'Research' }] }));

  // Claude Code: the manifest with its pointer; the methods come from the service as prompts.
  out.set('plugins/claude/.claude-plugin/plugin.json', json({ name: 'dig', version: VERSION, ...CLAUDE, mcpServers: { dig: launch } }));

  // Antigravity: the manifest, mcp_config.json, logo and methods with disable-model-invocation on source methods.
  out.set('plugins/antigravity/plugin.json', json(ANTIGRAVITY));
  out.set('plugins/antigravity/mcp_config.json', json({ mcpServers: { dig: { ...launch, timeoutSeconds: 600 } } }));
  out.set('plugins/antigravity/assets/logo.png', await readFile(at('assets/logo.png')));

  // ChatGPT and Codex: the manifest, the pointer, the methods with their host files, and the images they name.
  out.set('plugins/chatgpt/.codex-plugin/plugin.json', json({ name: 'dig', version: VERSION, ...CODEX }));
  // The service reads keys.env itself, so no credential is passed through; only where the service lives.
  out.set('plugins/chatgpt/.mcp.json', json({ mcpServers: { dig: { ...launch, startup_timeout_sec: 30, tool_timeout_sec: 600, env_vars: ['DIG_STATE_DIR', 'DIG_PORT'] } } }));
  for (const image of ['logo.png', 'logo-dark.png', 'icon.png']) out.set(`plugins/chatgpt/assets/${image}`, await readFile(at(`assets/${image}`)));
  const glyphs = new Set();
  for (const dir of (await readdir(at('skills'), { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name).sort()) {
    for (const file of await files(at(`skills/${dir}`))) {
      const rel = relative(at('skills'), file);
      const bytes = await readFile(file);
      out.set(`plugins/chatgpt/skills/${rel}`, bytes);
      out.set(`plugins/antigravity/skills/${rel}`, rel === `${dir}/SKILL.md` ? antigravitySkill(dir, bytes.toString('utf8')) : bytes);
    }
    const { name, description } = frontMatter(await readFile(at(`skills/${dir}/SKILL.md`), 'utf8'));
    if (name !== dir || !description) throw new Error(`skills/${dir}/SKILL.md needs name ${dir} and a description`);
    out.set(`plugins/chatgpt/skills/${dir}/agents/openai.yaml`, openaiYaml(dir, description, PROMPTS));
    glyphs.add(glyph(dir));
  }
  for (const name of [...glyphs].sort()) { if (!GLYPHS[name]) throw new Error(`No glyph ${name}`); out.set(`plugins/chatgpt/assets/skills/${name}.svg`, tileSvg(name)); }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}
