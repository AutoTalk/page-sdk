import {useEffect, useRef} from "react";
import {useAgentElement, useAgentLook, useAgentRegion} from "@autotalk/page-sdk/react";
import {update, useShop} from "./shop";

const SALES = [{label: "Downtown", value: 48}, {label: "Airport", value: 31}, {label: "Harbor", value: 19}];

function drawChart(canvas: HTMLCanvasElement): void {
	const paint = canvas.getContext("2d");
	if (!paint) return;
	paint.fillStyle = "#fff";
	paint.fillRect(0, 0, canvas.width, canvas.height);
	paint.font = "16px system-ui, sans-serif";
	SALES.forEach(({label, value}, i) => {
		const y = 24 + i * 56;
		paint.fillStyle = "#1f6f78";
		paint.fillRect(110, y, value * 7, 32);
		paint.fillStyle = "#22262b";
		paint.fillText(label, 12, y + 22);
		paint.fillText(`$${value}k`, 118 + value * 7, y + 22);
	});
}

export function Reports() {
	const canvas = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		if (canvas.current) drawChart(canvas.current);
	}, []);
	useAgentLook("sales-chart", {
		label: "Sales by store this month",
		// A canvas is a picture already, and nothing private is ever drawn on this one.
		capture: () => new Promise<Blob>((resolve, reject) => {
			canvas.current?.toBlob((blob) => blob ? resolve(blob) : reject(new Error("no picture")), "image/png");
		}),
	}, canvas);
	const summary = useAgentRegion<HTMLElement>("sales-summary", {label: "Sales summary", outline: true});
	return (
		<>
			<h1>Reports</h1>
			<section ref={summary} className="card">
				<h2>This month</h2>
				<p>Sales are up <b>12%</b> on last month.</p>
				<p data-agent-redact>Profit margin: 41% (owners only)</p>
			</section>
			<canvas ref={canvas} className="card" width={520} height={190} role="img" aria-label="Sales by store: Downtown $48k, Airport $31k, Harbor $19k"/>
		</>
	);
}

export function Settings() {
	const {shopName, gatewayPassword} = useShop();
	const name = useAgentElement<HTMLInputElement>("shop-name", {label: "Shop name", ops: ["fill"], share: "value"});
	// Declared by mistake, on purpose: the SDK must neither read nor fill it.
	const password = useAgentElement<HTMLInputElement>("gateway-password", {label: "Payment gateway password", ops: ["fill", "clear", "click"], share: "value"});
	return (
		<>
			<h1>Settings</h1>
			<form className="card" onSubmit={(event) => event.preventDefault()}>
				<label>Shop name
					<input ref={name} value={shopName} onChange={(event) => update({shopName: event.target.value})}/>
				</label>
				<label>Payment gateway password
					<input ref={password} type="password" autoComplete="off" value={gatewayPassword} onChange={(event) => update({gatewayPassword: event.target.value})}/>
				</label>
			</form>
		</>
	);
}
