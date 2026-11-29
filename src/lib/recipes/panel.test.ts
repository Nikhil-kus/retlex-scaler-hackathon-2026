import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, JsxEmit } from 'typescript';
import * as runtime from 'react/jsx-runtime';
import * as engine from './engine';
import { recipes } from './data';

// Execute the actual component handlers with deterministic hooks. This does not
// claim browser rendering or microphone coverage; it verifies selection behavior.
type Element = { type: string; props: Record<string, unknown> & { children?: Element | Element[] } };
function setup() {
  const state: unknown[] = [];
  let cursor = 0;
  let additions = 0;
  let added: engine.RecipeSelection[] = [];
  const hooks = {
    useState: (initial: unknown) => {
      const slot = cursor++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], (value: unknown) => { state[slot] = typeof value === 'function' ? value(state[slot]) : value; }];
    },
    useRef: (initial: unknown) => {
      const slot = cursor++; if (!(slot in state)) state[slot] = { current: initial }; return state[slot];
    },
    useMemo: (fn: () => unknown) => fn(),
  };
  const compiled = transpileModule(readFileSync('src/components/RecipePanel.tsx', 'utf8') + '\nexport { RecipeIngredients };',
    { compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.ReactJSX } }).outputText;
  const fixtureModule = { exports: {} as { RecipeIngredients: (props: unknown) => Element } };
  new Function('require', 'exports', compiled)((id: string) => {
    if (id === 'react') return hooks;
    if (id === 'react/jsx-runtime') return runtime;
    if (id === '@/lib/recipes/engine') return engine;
    throw new Error(id);
  }, fixtureModule.exports);
  const recipe = recipes.find(r => r.id === 'palak-paneer')!;
  const catalog: engine.RecipeProduct[] = [{ id: 'p', shopId: 'A', name: 'Amul Fresh Paneer 200 g', baseUnit: 'pkt', baseQuantity: 1,
    packetWeight: 200, packetUnit: 'g', price: 90, costPrice: 70, localName: null, imageUrl: null, category: 'Dairy', barcode: null }];
  function render() {
    cursor = 0;
    const tree = fixtureModule.exports.RecipeIngredients({ recipe, lookup: { intent: 'RECIPE_LOOKUP', candidates: [recipe], servings: 4 },
      catalog, shopId: 'A', onAdd: (items: engine.RecipeSelection[]) => { additions++; added = items; } });
    const elements: Element[] = [];
    function walk(node: unknown) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const e = node as Element;
      if (e.props) { elements.push(e); walk(e.props.children); }
    }
    walk(tree);
    return elements;
  }
  const change = (element: Element, value: string | boolean) => (element.props.onChange as (e: unknown) => void)({ target: { value, checked: value } });
  const byLabel = (label: string) => render().find(e => e.props['aria-label'] === label)!;
  const add = () => render().find(e => e.type === 'button')!;
  return { render, change, byLabel, add, catalog, get additions() { return additions; }, get added() { return added; } };
}
test('recipe panel defaults to no selections, confirms unknown stock, and adds once under repeated clicks', () => {
  const h = setup();
  assert.equal(h.add().props.disabled, true);
  h.change(h.byLabel('Paneer product'), 'p');
  assert.equal(h.add().props.disabled, true);
  const checks = h.render().filter(e => e.type === 'input' && e.props.type === 'checkbox');
  h.change(checks[0], true);
  assert.equal(h.add().props.disabled, true);
  h.change(checks[1], true);
  assert.equal(h.add().props.disabled, false);
  const click = h.add().props.onClick as () => void;
  click(); click();
  assert.equal(h.additions, 1);
  assert.equal(h.added[0].quantity, 2); // 300g requirement → two 200g packets
});
test('serving changes reset selections; quantity changes require reconfirmation; unavailable stock blocks add', () => {
  const h = setup();
  h.change(h.byLabel('Paneer product'), 'p');
  for (const check of h.render().filter(e => e.type === 'input' && e.props.type === 'checkbox')) h.change(check, true);
  h.change(h.byLabel('Paneer purchase quantity'), '3');
  assert.equal(h.add().props.disabled, true);
  h.change(h.byLabel('Servings'), '10');
  assert.equal(h.byLabel('Paneer product').props.value, '');
  h.catalog[0].stockQuantity = 0; h.catalog[0].stockUnit = 'pkt';
  h.change(h.byLabel('Paneer product'), 'p');
  for (const check of h.render().filter(e => e.type === 'input' && e.props.type === 'checkbox')) h.change(check, true);
  assert.equal(h.add().props.disabled, true);
  assert.equal(h.additions, 0);
});
