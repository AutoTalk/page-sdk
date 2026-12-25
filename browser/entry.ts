/** The SDK as a page uses it, with a chat that only passes on what a test asks. */
import {createPageAgent, type PageAgentOptions} from "../src/index.js";

declare global {
	interface Window {
		startPage: (options?: Partial<PageAgentOptions>) => void;
		agent: ReturnType<typeof createPageAgent>;
	}
}

window.startPage = (options = {}) => {
	const iframe = document.getElementById("chat") as HTMLIFrameElement;
	window.agent = createPageAgent({iframe, chatOrigin: location.origin, dev: false, ...options});
};
