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

/** The shared block behaviour from /ink.js; the page still reads without it. */
interface Ink {
  json: (node: Element, value: unknown) => void;
}
declare global {
  interface Window {
    ink?: Ink;
  }
}

/** A titled frame around a value: a folding JSON tree with Copy, or plain text. */
function block(title: string, value: unknown): HTMLElement {
  const figure = document.createElement('figure');
  figure.className = 'block';
  const caption = document.createElement('figcaption');
  caption.textContent = title;
  const pre = document.createElement('pre');
  pre.tabIndex = 0;
  pre.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  figure.append(caption, pre);
  if (typeof value === 'object' && value !== null) window.ink?.json(pre, value);
  return figure;
}

/** One target's dispatched call: its name and result state, then the call and the reply. */
function target(title: string, id: string): HTMLElement {
  const article = document.createElement('article');
  article.className = 'target';
  article.dataset.target = id;
  const head = document.createElement('div');
  head.className = 'target-head';
  const heading = document.createElement('h3');
  heading.textContent = title;
  head.append(heading);
  article.append(head);
  return article;
}

const STATE_SHAPE = { ok: 'ok', error: 'fail', timeout: 'warn' } as const;

/** The result as a shape plus a word: filled circle ok, diamond error, half circle timeout. */
function badge(result: RunResult): HTMLElement {
  const span = document.createElement('span');
  span.className = `state ${STATE_SHAPE[result.status]}`;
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
    ...TARGETS.map(({ id, label, exportView }) => {
      const figure = block(label, exportView(compiled.tool));
      figure.dataset.target = id;
      return figure;
    }),
  );
  if (!parsed.ok) {
    status.textContent = 'Fix the arguments to dispatch the calls.';
    callsGrid.replaceChildren();
    return;
  }

  const results = await Promise.all(
    TARGETS.map(async (entry) => {
      const call = entry.callFor(compiled.tool.name, parsed.value);
      const result = await entry.run(compiled.tool, call, { denyDestructive: deny.checked });
      return { target: entry, call, result };
    }),
  );
  if (current !== generation) return;
  callsGrid.replaceChildren(
    ...results.map(({ target: { id, label }, call, result }) => {
      const article = target(label, id);
      article.querySelector('.target-head')?.append(badge(result));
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
    button.className = 'chip';
    button.textContent = preset.label;
    button.dataset.preset = preset.id;
    button.addEventListener('click', () => {
      load(preset);
    });
    return button;
  }),
);

definition.addEventListener('input', schedule);
args.addEventListener('input', schedule);
deny.addEventListener('change', () => void render());
load(DEFAULT_PRESET);
