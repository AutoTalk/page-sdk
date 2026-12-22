import {useCallback, useEffect, useRef, useState, type MouseEvent} from "react";
import type {PointRequest} from "@autotalk/page-sdk";
import {PageAgentProvider, useAgentFunction, useAgentRoute, usePageAgent} from "@autotalk/page-sdk/react";
import {useChat, useChatBridge} from "./chat";
import {Discounts} from "./Discounts";
import {Orders} from "./Orders";
import {Reports, Settings} from "./Other";
import {go, update, useShop} from "./shop";

const SCREENS = [
	{id: "nav-discounts", route: "discounts", path: "/discounts", label: "Discounts", Screen: Discounts},
	{id: "nav-orders", route: "orders", path: "/orders", label: "Orders", Screen: Orders},
	{id: "nav-reports", route: "reports", path: "/reports", label: "Reports", Screen: Reports},
	{id: "nav-settings", route: "settings", path: "/settings", label: "Settings", Screen: Settings},
] as const;
/** The menu is declared with attributes; everything else is registered. */
const ATTRIBUTE_IDS = SCREENS.map((screen) => screen.id);
const EVENTS = ["discount.saved", "order.opened", "order.refunded", "route.changed"];

function Declarations() {
	useAgentRoute("discounts", {label: "Discounts", navigate: () => go("/discounts")});
	useAgentRoute("orders", {label: "Orders", navigate: () => go("/orders")});
	useAgentRoute("reports", {label: "Reports", navigate: () => go("/reports")});
	useAgentRoute("settings", {label: "Settings", navigate: () => go("/settings")});
	useAgentRoute("order", {
		label: "One order",
		params: [{name: "orderId", label: "Order id, like o_1200", required: true}],
		navigate: ({orderId}) => {
			go("/orders");
			update((now) => ({openOrderId: now.orders.some((order) => order.id === orderId) ? orderId! : null}));
		},
	});
	const {orders, route} = useShop();
	useAgentFunction("count-orders", {
		label: "Count orders",
		description: "How many orders have a status, over the whole shop.",
		params: [{name: "status", label: "paid, shipped or refunded", required: true, type: "string"}],
		risk: "none",
		run: ({status}) => ({status, count: orders.filter((order) => order.status === status).length}),
	});
	const agent = usePageAgent();
	const last = useRef(route);
	useEffect(() => {
		if (last.current === route) return;
		last.current = route;
		agent?.emitEvent("route.changed", {route});
	}, [agent, route]);
	return null;
}

function PointMark({point, onClose}: {point: PointRequest; onClose: () => void}) {
	const [box, setBox] = useState(() => point.element.getBoundingClientRect());
	useEffect(() => {
		point.element.scrollIntoView({block: "center"});
		const follow = () => setBox(point.element.getBoundingClientRect());
		follow();
		window.addEventListener("resize", follow);
		window.addEventListener("scroll", follow, true);
		return () => {
			window.removeEventListener("resize", follow);
			window.removeEventListener("scroll", follow, true);
		};
	}, [point]);
	return (
		<>
			<div className="ring" data-testid="point-ring" style={{top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12}}/>
			<div className="card mark" role="note" data-testid="point-mark" style={{top: box.bottom + 14, left: Math.max(12, Math.min(box.left, window.innerWidth - 292))}}>
				<b>{point.title ?? point.label}</b>
				<p>{point.text}</p>
				<button type="button" onClick={onClose}>Close</button>
			</div>
		</>
	);
}

export function App() {
	const chat = useChat();
	const origin = chat && chat !== "none" ? chat.origin : null;
	const iframe = useRef<HTMLIFrameElement>(null);
	const panel = useRef<HTMLElement>(null);
	const {route, openOrderId} = useShop();
	const [chatOpen, setChatOpen] = useState(() => window.innerWidth > 800);
	const [point, setPoint] = useState<PointRequest | null>(null);
	const screen = SCREENS.find((entry) => route.startsWith(entry.path)) ?? SCREENS[0];
	const dialog = openOrderId ? `Order ${openOrderId}` : null;
	useChatBridge(iframe, origin, {route, title: screen.label, dialog});
	useEffect(() => {
		document.title = `${screen.label} · Paper Lantern`;
		setPoint(null);
	}, [screen, openOrderId]);
	const showPoint = useCallback((request: PointRequest) => {
		// The full-screen chat of a phone would cover the mark.
		if (window.innerWidth <= 800) setChatOpen(false);
		setPoint(request);
		return true;
	}, []);
	const follow = (event: MouseEvent, path: string) => {
		event.preventDefault();
		go(path);
	};
	return (
		<PageAgentProvider
			iframeRef={iframe} chatOrigin={origin} attributeIds={ATTRIBUTE_IDS} events={EVENTS} ownUi={[panel]}
			getTitle={() => screen.label} getDialog={() => dialog} onPoint={showPoint} onPointEnd={() => setPoint(null)}
			onControl={({open, minimize}) => {
				if (open) setChatOpen(true);
				// Side by side on a wide screen, the chat covers nothing.
				if (minimize && window.innerWidth <= 800) setChatOpen(false);
			}}
		>
			<Declarations/>
			<header>
				<strong>Paper Lantern</strong>
				<nav aria-label="Shop">
					{SCREENS.map(({id, path, label}) => (
						<a
							key={id} href={path} aria-current={path === screen.path ? "page" : undefined} onClick={(event) => follow(event, path)}
							data-guide={id} data-guide-label={`${label} (menu)`} data-agent-ops="click"
						>{label}</a>
					))}
				</nav>
				<button type="button" className="chat-toggle" aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>Assistant</button>
			</header>
			<div className={chatOpen ? "layout with-chat" : "layout"}>
				<main><screen.Screen/></main>
				<aside ref={panel} className="chat" aria-label="Assistant" data-open={chatOpen}>
					<div className="chat-head"><b>Assistant</b><button type="button" onClick={() => setChatOpen(false)}>Close</button></div>
					{chat === "none" && <p className="hint">No chat is set up. Serve <code>/demo-config.json</code> and <code>/demo-session</code> next to this page.</p>}
					{chat && chat !== "none" && <iframe ref={iframe} src={chat.src} title="Assistant chat" allow="microphone"/>}
				</aside>
			</div>
			{point && <PointMark point={point} onClose={() => setPoint(null)}/>}
		</PageAgentProvider>
	);
}
