// Browser entry for /playground: wires the editors to the engine and renders every target.
// Nothing typed here is stored, logged or sent over the network.
import { compileDefinition, parseArgs, TARGETS, type RunResult } from './engine.ts';
import { DEFAULT_PRESET, PRESETS, type Preset } from './presets.ts';

const DEBOUNCE_MS = 250;

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing from the page`);
  return found;
}

const definition = element('definition') as HTMLTextAreaElement;
const args = element('args') as HTMLTextAreaElement;
const deny = element('deny-destructive') as HTMLInputElement;
const problem = element('problem');
const status = element('status');
const exportsGrid = element('exports');
const callsGrid = element('calls');
const presetBar = element('presets');

let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function pretty(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function card(title: string, id: string): HTMLElement {
  const article = document.createElement('article');
  article.className = 'card';
  article.dataset.target = id;
  const heading = document.createElement('h3');
  heading.textContent = title;
  article.append(heading);
  return article;
}

function block(label: string, value: unknown): HTMLElement {
  const wrapper = document.createElement('div');
  const caption = document.createElement('p');
  caption.className = 'label';
  caption.textContent = label;
  const pre = document.createElement('pre');
  pre.tabIndex = 0;
  pre.textContent = pretty(value);
  wrapper.append(caption, pre);
  return wrapper;
}

function badge(result: RunResult): HTMLElement {
  const span = document.createElement('span');
  span.className = `badge ${result.status}`;
  span.dataset.status = result.status;
  span.textContent =
    result.status === 'ok' ? 'ok' : result.status === 'error' ? result.code : 'timed out';
  return span;
}

function showProblem(message: string | undefined): void {
  problem.hidden = message === undefined;
  problem.textContent = message ?? '';
}

async function render(): Promise<void> {
  const current = ++generation;
  const compiled = compileDefinition(definition.value);
  if (!compiled.ok) {
    showProblem(`Definition error. ${compiled.message}`);
    status.textContent = 'Fix the definition to see the exports.';
    exportsGrid.replaceChildren();
    callsGrid.replaceChildren();
    return;
  }
  const parsed = parseArgs(args.value);
  if (!parsed.ok) showProblem(parsed.message);
  else showProblem(undefined);

  exportsGrid.replaceChildren(
    ...TARGETS.map((target) => {
      const article = card(target.label, target.id);
      article.append(block('Definition sent to the SDK', target.exportView(compiled.tool)));
      return article;
    }),
  );
  if (!parsed.ok) {
    status.textContent = 'Fix the arguments to dispatch the calls.';
    callsGrid.replaceChildren();
    return;
  }

  const results = await Promise.all(
    TARGETS.map(async (target) => {
      const call = target.callFor(compiled.tool.name, parsed.value);
      const result = await target.run(compiled.tool, call, { denyDestructive: deny.checked });
      return { target, call, result };
    }),
  );
  if (current !== generation) return;
  callsGrid.replaceChildren(
    ...results.map(({ target, call, result }) => {
      const article = card(target.label, target.id);
      article.querySelector('h3')?.append(' ', badge(result));
      article.append(block('Call from the model', call));
      article.append(
        block(
          'Reply from dispatch()',
          result.status === 'timeout' ? 'The tool did not finish within 3 s.' : result.reply,
        ),
      );
      return article;
    }),
  );
  const codes = new Set(results.map(({ result }) => badgeText(result)));
  status.textContent =
    codes.size === 1
      ? `All ${String(results.length)} formats: ${[...codes].join('')}.`
      : `Results differ: ${[...codes].join(', ')}.`;
}

function badgeText(result: RunResult): string {
  return result.status === 'error' ? result.code : result.status;
}

function schedule(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void render(), DEBOUNCE_MS);
}

function load(preset: Preset): void {
  definition.value = preset.definition;
  args.value = preset.args;
  deny.checked = preset.id === 'destructive';
  for (const button of presetBar.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === preset.id));
  }
  void render();
}

presetBar.replaceChildren(
  ...PRESETS.map((preset) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = preset.label;
    button.dataset.preset = preset.id;
    button.addEventListener('click', () => {
      load(preset);
    });
    return button;
  }),
);

const themeToggle = element('theme') as HTMLButtonElement;
themeToggle.setAttribute(
  'aria-pressed',
  String(matchMedia('(prefers-color-scheme: dark)').matches),
);
themeToggle.addEventListener('click', () => {
  const root = document.documentElement;
  const dark =
    root.dataset.theme === 'dark' ||
    (root.dataset.theme === undefined && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'light' : 'dark';
  themeToggle.setAttribute('aria-pressed', String(!dark));
});

definition.addEventListener('input', schedule);
args.addEventListener('input', schedule);
deny.addEventListener('change', () => void render());
load(DEFAULT_PRESET);
