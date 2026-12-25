/** Common components that take a press and not a click, as many apps use them. */
import {useState} from "react";
import {createRoot} from "react-dom/client";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import * as Select from "@radix-ui/react-select";
import * as Switch from "@radix-ui/react-switch";
import * as Tabs from "@radix-ui/react-tabs";

function App() {
	const [log, setLog] = useState<string[]>([]);
	const did = (what: string) => setLog((before) => [...before, what]);
	return (
		<>
			<Tabs.Root defaultValue="orders">
				<Tabs.List aria-label="Sections"><Tabs.Trigger value="orders">Orders</Tabs.Trigger><Tabs.Trigger value="rules">Rules</Tabs.Trigger></Tabs.List>
				<Tabs.Content value="orders"><p>12 orders today</p></Tabs.Content>
				<Tabs.Content value="rules"><p>No rules yet</p></Tabs.Content>
			</Tabs.Root>
			<Menu.Root>
				<Menu.Trigger>More</Menu.Trigger>
				<Menu.Portal><Menu.Content><Menu.Item onSelect={() => did("duplicated")}>Duplicate</Menu.Item><Menu.Item onSelect={() => did("deleted")}>Delete</Menu.Item></Menu.Content></Menu.Portal>
			</Menu.Root>
			<Select.Root onValueChange={(value) => did(`store ${value}`)}>
				<Select.Trigger aria-label="Store"><Select.Value placeholder="Choose a store"/></Select.Trigger>
				<Select.Portal><Select.Content><Select.Viewport>
					<Select.Item value="st_1"><Select.ItemText>Downtown</Select.ItemText></Select.Item>
					<Select.Item value="st_2"><Select.ItemText>Airport</Select.ItemText></Select.Item>
				</Select.Viewport></Select.Content></Select.Portal>
			</Select.Root>
			<div><label htmlFor="gift">Gift wrap</label><Checkbox.Root id="gift" onCheckedChange={(on) => did(`gift ${on}`)}><Checkbox.Indicator>x</Checkbox.Indicator></Checkbox.Root></div>
			<div><label htmlFor="live">Shop is open</label><Switch.Root id="live" onCheckedChange={(on) => did(`open ${on}`)}><Switch.Thumb/></Switch.Root></div>
			<Dialog.Root>
				<Dialog.Trigger>New discount</Dialog.Trigger>
				<Dialog.Portal><Dialog.Overlay/><Dialog.Content aria-describedby={undefined}>
					<Dialog.Title>New discount</Dialog.Title>
					<label>Code <input name="code"/></label>
					<button type="button" onClick={() => did("saved")}>Save</button>
					<Dialog.Close>Close</Dialog.Close>
				</Dialog.Content></Dialog.Portal>
			</Dialog.Root>
			<p id="log">{log.join(", ")}</p>
		</>
	);
}
createRoot(document.getElementById("app")!).render(<App/>);
