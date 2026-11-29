'use client';
import { useMemo, useRef, useState } from 'react';
import { createIngredientMatcher, scaleIngredients, stockStatus, saleQuantityStep, validSaleQuantity, type RecipeLookup, type RecipeProduct, type RecipeSelection } from '@/lib/recipes/engine';
import type { Recipe } from '@/lib/recipes/data';

type Props = { lookup: RecipeLookup; catalog: RecipeProduct[]; shopId: string; onClose: () => void; onAdd: (items: RecipeSelection[]) => void };
export default function RecipePanel(props: Props) {
  const [chosen, setChosen] = useState<Recipe | undefined>(props.lookup.candidates.length === 1 ? props.lookup.candidates[0] : undefined);
  return <section aria-label="Recipe ingredients" className="m-3 rounded-2xl border border-rose-200 bg-white p-4 shadow-sm max-h-[70vh] overflow-auto">
    <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-lg">Ingredients / सामग्री</h2><button type="button" onClick={props.onClose} className="rounded-lg border px-3 py-2">Return to billing</button></div>
    {!chosen ? <div className="space-y-3 py-3">
      <p role="status">{props.lookup.candidates.length ? 'Choose the dish you meant.' : 'This dish is not in the recipe list yet. Try “Poha recipe list” or return to billing.'}</p>
      {props.lookup.candidates.map(recipe => <button type="button" className="rounded-lg border p-3 mr-2" key={recipe.id} onClick={() => setChosen(recipe)}>{recipe.name} · {recipe.hindiName}</button>)}
    </div> : <RecipeIngredients key={chosen.id} {...props} recipe={chosen} />}
  </section>;
}
function RecipeIngredients({ recipe, lookup, catalog, shopId, onAdd }: Props & { recipe: Recipe }) {
  const [servings, setServings] = useState(lookup.error ? 4 : lookup.servings);
  const [choices, setChoices] = useState<Record<string, { productId: string; quantity: number; selected: boolean; confirmed: boolean }>>({});
  const [error, setError] = useState(lookup.error || '');
  const submitted = useRef(false);
  const match = useMemo(() => createIngredientMatcher(catalog, shopId), [catalog, shopId]);
  const rows = useMemo(() => scaleIngredients(recipe, servings).map(ingredient => ({ ingredient, matches: match(ingredient) })), [recipe, servings, match]);
  const selected: RecipeSelection[] = [];
  let invalid = false;
  for (const { ingredient, matches } of rows) {
    const choice = choices[ingredient.id];
    if (!choice?.selected) continue;
    const candidate = matches.find(m => m.product.id === choice.productId);
    if (!candidate) { invalid = true; continue; }
    const status = stockStatus(candidate.product, choice.quantity);
    const needsConfirmation = candidate.uncertain || status === 'Stock unknown' || candidate.quantity === null;
    if (status === 'Insufficient stock' || !validSaleQuantity(candidate.product, choice.quantity) || (needsConfirmation && !choice.confirmed)) invalid = true;
    selected.push({ product: candidate.product, quantity: choice.quantity, confirmed: !needsConfirmation || choice.confirmed });
  }
  return <>
    <h3 className="font-semibold mt-3">{recipe.name} · {recipe.hindiName}</h3>
    <p className="text-xs text-slate-600 my-2">Approximate home-style quantities; regional recipes vary. Dry weights before soaking. Water omitted; adjust salt and spices to taste. Frying oil is an estimate. Check stock with the shop.</p>
    <label className="flex items-center gap-2 my-3">Servings / लोग <input aria-label="Servings" type="number" min="1" max="100" value={servings} className="w-20 border rounded p-2" onChange={event => {
      const value = Number(event.target.value);
      if (Number.isInteger(value) && value >= 1 && value <= 100) { setServings(value); setChoices({}); setError(''); }
    }} /></label>
    <div className="space-y-3">{rows.map(({ ingredient, matches }) => {
      const choice = choices[ingredient.id];
      const candidate = matches.find(m => m.product.id === choice?.productId);
      const status = candidate ? stockStatus(candidate.product, choice.quantity) : matches.length ? 'Choose a product' : 'Not stocked';
      const update = (patch: Partial<NonNullable<typeof choice>>) => setChoices(prev => ({ ...prev, [ingredient.id]: { ...(prev[ingredient.id] || { productId: '', quantity: 0, selected: false, confirmed: false }), ...patch } }));
      return <div key={ingredient.id} className="rounded-xl border p-3 space-y-2">
        <div className="flex justify-between gap-2"><span className="font-medium">{ingredient.name}{ingredient.optional ? ' (optional)' : ''}</span><span>{ingredient.quantity} {ingredient.unit}</span></div>
        <select aria-label={`${ingredient.name} product`} value={choice?.productId || ''} className="w-full rounded border p-2" disabled={!matches.length} onChange={event => {
          const chosen = matches.find(m => m.product.id === event.target.value);
          update({ productId: event.target.value, quantity: chosen?.quantity ?? 0, selected: false, confirmed: false });
        }}><option value="">{matches.length ? 'Choose catalog product' : 'Not stocked — no safe match'}</option>{matches.map(m => <option key={m.product.id} value={m.product.id}>{m.product.name} ({m.product.baseUnit}){m.uncertain ? ' — match uncertain' : ''}</option>)}</select>
        {candidate && <>
          <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2"><input type="checkbox" checked={choice.selected} onChange={event => update({ selected: event.target.checked })} /> Select</label>
            <label>Buy <input aria-label={`${ingredient.name} purchase quantity`} className="w-24 border rounded p-2" type="number" min="0" step={saleQuantityStep(candidate.product) || 'any'} value={choice.quantity || ''} onChange={event => update({ quantity: Number(event.target.value), confirmed: false })} /> {candidate.product.baseUnit}</label>
            <span className="text-sm">{status}{candidate.uncertain ? ' · Match uncertain' : ''}</span>
          </div>
          {candidate.quantity === null && <p className="text-sm text-amber-800">Package size is unknown or incompatible. Check the pack and enter its sale quantity.</p>}
          {!validSaleQuantity(candidate.product, choice.quantity) && <p className="text-sm text-amber-800">Enter a positive quantity in sale increments of {saleQuantityStep(candidate.product) || 'the checked pack size'} {candidate.product.baseUnit}.</p>}
          {(candidate.uncertain || status === 'Stock unknown' || candidate.quantity === null) && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={choice.confirmed} onChange={event => update({ confirmed: event.target.checked })} /> I checked this product, pack quantity and physical stock.</label>}
        </>}
      </div>;
    })}</div>
    {error && <p role="alert" className="text-red-700 my-2">{error}</p>}
    <button type="button" disabled={!selected.length || invalid} className="mt-4 rounded-xl bg-rose-600 text-white px-4 py-3 disabled:opacity-40" onClick={() => {
      if (submitted.current || invalid || !selected.length) return;
      submitted.current = true;
      try { onAdd(selected); } catch (failure) { submitted.current = false; setError(failure instanceof Error ? failure.message : 'Could not add selections.'); }
    }}>Add selected products to bill ({selected.length})</button>
  </>;
}
