import {useEffect, useId, useRef, useState, type FormEvent} from "react";
import {PageActionError} from "@autotalk/page-sdk";
import {useAgentElement, useAgentMessage, useAgentRegion, usePageAgent} from "@autotalk/page-sdk/react";
import {CATEGORIES, saveDiscount, STORES, useShop} from "./shop";

/** Not a native select: the agent needs the handler below to choose in it. */
function CategoryCombobox({value, onChange}: {value: string; onChange: (value: string) => void}) {
	const [open, setOpen] = useState(false);
	const list = useId();
	const ref = useAgentElement<HTMLButtonElement>("discount-category", {
		label: "Category",
		role: "combobox",
		ops: ["select"],
		share: "value",
		state: () => ({value, options: CATEGORIES}),
		handlers: {
			select: ({value: chosen}) => {
				if (!CATEGORIES.some((category) => category.value === chosen)) throw new PageActionError("value_rejected", "That is not one of the categories.");
				onChange(chosen!);
				setOpen(false);
			},
		},
	});
	return (
		<div className="combobox">
			<button
				ref={ref} type="button" role="combobox" aria-expanded={open} aria-controls={list} aria-label="Category"
				onClick={() => setOpen(!open)} onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
			>
				{CATEGORIES.find((category) => category.value === value)?.label}
			</button>
			<ul id={list} role="listbox" aria-label="Category" hidden={!open}>
				{CATEGORIES.map((category) => (
					<li key={category.value} role="option" aria-selected={category.value === value}>
						<button type="button" onClick={() => {
							onChange(category.value);
							setOpen(false);
						}}>{category.label}</button>
					</li>
				))}
			</ul>
		</div>
	);
}

const EMPTY = {code: "", percent: "", store: STORES[0]!.value, category: CATEGORIES[0]!.value};

export function Discounts() {
	const {discounts} = useShop();
	const agent = usePageAgent();
	const [draft, setDraft] = useState(EMPTY);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState<string | null>(null);
	const codeField = useRef<HTMLInputElement>(null);
	useAgentElement("discount-code", {label: "Discount code", ops: ["fill", "clear"], share: "value"}, codeField);
	const percent = useAgentElement<HTMLInputElement>("discount-percent", {label: "Percent off", ops: ["fill"], share: "value"});
	const store = useAgentElement<HTMLSelectElement>("discount-store", {label: "Store", ops: ["select"], share: "value"});
	const save = useAgentElement<HTMLButtonElement>("discount-save", {label: "Save discount", ops: ["click"], risk: "confirm"});
	const list = useAgentRegion<HTMLTableElement>("discounts-list", {
		label: "Discounts",
		columns: ["Code", "Percent", "Store"],
		rows: () => ({
			rows: discounts.map((discount) => ({key: discount.id, cells: [discount.code, String(discount.percent), storeName(discount.store)]})),
			totalRows: discounts.length,
		}),
	});
	const alert = useAgentMessage<HTMLParagraphElement>({role: "alert"});
	const status = useAgentMessage<HTMLParagraphElement>({role: "status"});

	useEffect(() => {
		codeField.current?.setAttribute("aria-invalid", String(error !== null));
	}, [error]);

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const problem = saveDiscount({...draft, percent: Number(draft.percent)});
		setError(problem);
		setSaved(problem ? null : `${draft.code.toUpperCase()} was saved.`);
		if (problem) return;
		setDraft(EMPTY);
		agent?.emitEvent("discount.saved", {code: draft.code.toUpperCase()});
	};

	return (
		<>
			<h1>Discounts</h1>
			<form className="card" onSubmit={submit} noValidate>
				<label>Discount code
					<input ref={codeField} name="code" value={draft.code} autoComplete="off" onChange={(event) => setDraft({...draft, code: event.target.value})}/>
				</label>
				<label>Percent off
					<input ref={percent} name="percent" type="number" min={1} max={90} value={draft.percent} onChange={(event) => setDraft({...draft, percent: event.target.value})}/>
				</label>
				<label>Store
					<select ref={store} name="store" value={draft.store} onChange={(event) => setDraft({...draft, store: event.target.value})}>
						{STORES.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
					</select>
				</label>
				<div className="field">Category
					<CategoryCombobox value={draft.category} onChange={(category) => setDraft((now) => ({...now, category}))}/>
				</div>
				<p ref={alert} role="alert" className="error">{error}</p>
				<p ref={status} role="status" className="success">{saved}</p>
				<button ref={save} type="submit" className="primary">Save discount</button>
			</form>
			<div className="scroll">
				<table ref={list} className="card">
					<thead><tr><th>Code</th><th>Percent</th><th>Store</th></tr></thead>
					<tbody>
						{discounts.map((discount) => (
							<tr key={discount.id}><td>{discount.code}</td><td>{discount.percent}%</td><td>{storeName(discount.store)}</td></tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}

function storeName(id: string): string {
	return STORES.find((store) => store.value === id)?.label ?? id;
}
