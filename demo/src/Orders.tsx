import {useEffect, useState} from "react";
import {useAgentElement, useAgentFunction, useAgentRegion, usePageAgent} from "@autotalk/page-sdk/react";
import {filteredOrders, money, setOrderStatus, update, useShop, type Order, type OrderStatus} from "./shop";

const ROW_HEIGHT = 48;
const LIST_HEIGHT = 480;

function OrderDialog({order}: {order: Order}) {
	const close = () => update({openOrderId: null});
	const agent = usePageAgent();
	const refund = useAgentElement<HTMLButtonElement>("order-refund", {label: `Refund order ${order.id}`, ops: ["click"], risk: "confirm"});
	const ship = useAgentElement<HTMLButtonElement>("order-ship", {label: `Mark order ${order.id} as shipped`, ops: ["click"], risk: "confirm"});
	const closeButton = useAgentElement<HTMLButtonElement>("order-close", {label: "Close the order", ops: ["click"], risk: "none"});
	useEffect(() => {
		closeButton.current?.focus({preventScroll: true});
	}, [closeButton]);
	return (
		// Over the shop only: a native modal would also lock the chat, and with it the person's Allow button.
		<div className="backdrop">
			<div role="dialog" aria-modal="true" aria-labelledby="order-title" className="card modal" onKeyDown={(event) => event.key === "Escape" && close()}>
				<h2 id="order-title">Order {order.id}</h2>
				<p>{order.customer}, {money(order.total)}, {order.status}</p>
				{order.note && <blockquote>{order.note}</blockquote>}
				<div className="actions">
					<button ref={ship} type="button" disabled={order.status !== "paid"} onClick={() => setOrderStatus(order.id, "shipped")}>Mark as shipped</button>
					<button
						ref={refund} type="button" className="danger" disabled={order.status === "refunded"}
						onClick={() => {
							setOrderStatus(order.id, "refunded");
							agent?.emitEvent("order.refunded", {orderId: order.id});
						}}
					>Refund</button>
					<button ref={closeButton} type="button" onClick={close}>Close</button>
				</div>
			</div>
		</div>
	);
}

export function Orders() {
	const shop = useShop();
	const agent = usePageAgent();
	const orders = filteredOrders(shop);
	const [top, setTop] = useState(0);
	const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - 3);
	const shown = orders.slice(first, first + Math.ceil(LIST_HEIGHT / ROW_HEIGHT) + 6);
	const open = (id: string) => {
		update({openOrderId: id});
		agent?.emitEvent("order.opened", {orderId: id});
	};
	const filter = useAgentElement<HTMLSelectElement>("orders-status", {label: "Status", ops: ["select"], share: "value"});
	const list = useAgentRegion<HTMLDivElement>("orders", {
		label: "Orders",
		role: "table",
		columns: ["Order", "Customer", "Total", "Status", "Customer's note"],
		// The customers write the notes, so the whole list is quoted to the agent.
		untrusted: true,
		// From the data, not the page: only a few of the 200 rows are ever in the document.
		rows: (limit) => ({
			rows: orders.slice(first, first + limit).map((order) => ({key: order.id, cells: [order.id, order.customer, money(order.total), order.status, order.note]})),
			totalRows: orders.length,
		}),
		rowActions: {open: ({rowKey}) => open(rowKey)},
	});
	useAgentFunction("export-orders", {
		label: "Export orders",
		description: "Makes a CSV file of the orders in the list now.",
		risk: "confirm",
		run: () => {
			update((now) => ({exports: now.exports + 1}));
			return {exported: orders.length};
		},
	});
	const opened = shop.orders.find((order) => order.id === shop.openOrderId);
	return (
		<>
			<h1>Orders</h1>
			<label className="inline">Status
				<select ref={filter} value={shop.statusFilter} onChange={(event) => update({statusFilter: event.target.value as OrderStatus | "all"})}>
					<option value="all">All</option>
					<option value="paid">Paid</option>
					<option value="shipped">Shipped</option>
					<option value="refunded">Refunded</option>
				</select>
			</label>
			<div ref={list} className="card orders" style={{height: LIST_HEIGHT}} onScroll={(event) => setTop(event.currentTarget.scrollTop)}>
				<div style={{height: orders.length * ROW_HEIGHT, position: "relative"}}>
					{shown.map((order, i) => (
						<button key={order.id} type="button" className="order" style={{top: (first + i) * ROW_HEIGHT, height: ROW_HEIGHT}} onClick={() => open(order.id)}>
							<b>{order.id}</b><span>{order.customer}</span><span>{money(order.total)}</span><span>{order.status}</span><i>{order.note}</i>
						</button>
					))}
				</div>
			</div>
			{opened && <OrderDialog order={opened}/>}
		</>
	);
}
