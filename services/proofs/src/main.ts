import { hexToNumber } from "viem";
import { createServer } from "node:http";
import { realtime } from "univo/realtime";
import { getRequestListener } from "@hono/node-server";

import { app } from "./http.ts";
import { node } from "./rpc.ts";
import { indexer } from "./indexer.ts";
import { databases, initialize } from "./sqlite.ts";

let closeServer: Promise<void> | undefined;

const controller = new AbortController();
const server = createServer(getRequestListener(app.fetch));

function shutdown() {
	if (controller.signal.aborted) {
		return;
	}

	controller.abort();

	if (server.listening) {
		closeServer = new Promise<void>((resolve) => server.close(() => resolve()));
		server.closeIdleConnections();
	}
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

try {
	controller.signal.throwIfAborted();

	const { chains } = await indexer.request({ method: "public_getMetadata", params: [] });

	for (const chain of chains) {
		initialize(hexToNumber(chain));
	}

	realtime({ node, indexer });

	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(3000, "127.0.0.1", resolve);
	});

	console.log("Proof service listening on http://127.0.0.1:3000");

	await new Promise<void>((resolve) => {
		if (controller.signal.aborted) resolve();
		else controller.signal.addEventListener("abort", () => resolve(), { once: true });
	});
} catch (error) {
	if (!controller.signal.aborted) {
		console.error(error);
		process.exitCode = 1;
	}
} finally {
	shutdown();

	await closeServer;

	for (const db of databases.values()) {
		db.close();
	}

	process.exit(process.exitCode ?? 0);
}
