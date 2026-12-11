import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { bytesToHex, hexToBytes, numberToHex, type Hex } from "viem";

import { chainId } from "./rpc.ts";
import { databases } from "./sqlite.ts";
import { indexer, proxy } from "./indexer.ts";
import { EMPTY_HASHES, leafHash, parentHash, TREE_CAPACITY, TREE_DEPTH, ZERO_HASH } from "./helpers.ts";

export const app = new Hono();

app.use(
	"*",
	cors({
		origin: "*",
		allowMethods: ["GET", "HEAD", "POST", "OPTIONS"],
		allowHeaders: ["Content-Type", "Authorization", "Content-Encoding"],
	}),
);

app.use("*", async (context, next) => {
	context.header("Cache-Control", "no-store");
	await next();
});

app.notFound((context) => {
	return context.json({ error: "Not found" }, 404);
});

app.onError((error, context) => {
	console.error(`[proof chain ${context.req.query("chain") ?? "unknown"}]`, error);
	context.header("Cache-Control", "no-store");
	return context.json({ error: "Internal server error" }, 500);
});

app.get("/health", (context) => {
	return context.json({ status: "ok" });
});

app.post("/indexer", (context) => {
	return proxy(context.req.raw);
});

app.use("/proof", async (context, next) => {
	if (context.req.method !== "GET") {
		context.header("Allow", "GET");
		return context.json({ error: "Method not allowed" }, 405);
	}

	await next();
});

app.use("/bootstrap", async (context, next) => {
	if (context.req.method !== "GET") {
		context.header("Allow", "GET");
		return context.json({ error: "Method not allowed" }, 405);
	}

	await next();
});

app.get("/proof", async (context) => {
	let chain: number;
	let block: number;
	let rootHeight: number;

	try {
		const query = context.req.queries();

		for (const name of ["chain", "block", "root"] as const) {
			const values = query[name];

			if (!values || values.length !== 1 || !/^(0|[1-9][0-9]*)$/.test(values[0]!)) {
				throw new Error(`Supply exactly one decimal ${name} parameter`);
			}

			if (!Number.isSafeInteger(Number(values[0]))) {
				throw new Error(`${name} exceeds the safe integer range`);
			}
		}

		chain = Number(query.chain![0]);
		block = Number(query.block![0]);
		rootHeight = Number(query.root![0]);

		if (block > rootHeight) {
			throw new Error("Block must not exceed root height");
		}
	} catch (error) {
		return context.json({ error: (error as Error).message }, 400);
	}

	if (chain !== chainId) {
		return context.json({ error: "Chain is not supported" }, 404);
	}

	try {
		const db = databases.get(chain)!;

		const finalizedHeight = await indexer.request({
			method: "public_getFinalizedHeight",
			params: [numberToHex(chain)],
		});

		// Checking just block is insufficient: sibling subtrees must also be finalized.
		if (rootHeight > finalizedHeight) {
			return context.json({ error: `Requested root height ${rootHeight} exceeds the indexed finalized height ${finalizedHeight}` }, 409);
		}

		const rootHeights = [
			...new Set([1_000_000, 100_000, 10_000, 1_000, 100].map((interval) => Math.floor(finalizedHeight / interval) * interval)),
		];

		if (!rootHeights.includes(rootHeight)) {
			return context.json(
				{ error: `Requested root height ${rootHeight} is not available; allowed root heights are ${rootHeights.join(", ")}` },
				400,
			);
		}

		const row = db.prepare("SELECT hash FROM blocks WHERE number = ?").get(block) as { hash: Uint8Array } | undefined;

		if (!row) {
			return context.json({ error: `Block ${block} has not been indexed`, block }, 503);
		}

		const siblings: Hex[] = [];

		let position = block;

		for (let level = 0; level < TREE_DEPTH; level++) {
			const sibling = subtree(chain, rootHeight, level, position % 2 === 0 ? position + 1 : position - 1);
			siblings.push(sibling);
			position = Math.floor(position / 2);
		}

		context.header("Cache-Control", "public, max-age=31536000, immutable");

		return context.json({ siblings });
	} catch (error) {
		if (error instanceof HTTPException) {
			return error.getResponse();
		}

		throw error;
	}
});

app.get("/bootstrap", async (context) => {
	let chain: number;
	let height: number;

	try {
		const query = context.req.queries();

		for (const name of ["chain", "root"] as const) {
			const values = query[name];

			if (!values || values.length !== 1 || !/^(0|[1-9][0-9]*)$/.test(values[0]!)) {
				throw new Error(`Supply exactly one decimal ${name} parameter`);
			}

			if (!Number.isSafeInteger(Number(values[0]))) {
				throw new Error(`${name} exceeds the safe integer range`);
			}
		}

		chain = Number(query.chain![0]);
		height = Number(query.root![0]);

		if (height >= TREE_CAPACITY) {
			throw new Error("Root height must be less than 2^32");
		}
	} catch (error) {
		return context.json({ error: (error as Error).message }, 400);
	}

	if (chain !== chainId) {
		return context.json({ error: "Chain is not supported" }, 404);
	}

	try {
		const finalizedHeight = await indexer.request({
			method: "public_getFinalizedHeight",
			params: [numberToHex(chain)],
		});

		if (height > finalizedHeight) {
			return context.json({ error: `Requested root height ${height} exceeds the indexed finalized height ${finalizedHeight}` }, 409);
		}

		const db = databases.get(chain)!;
		const row = db.prepare("SELECT hash FROM blocks WHERE number = ?").get(height) as { hash: Uint8Array } | undefined;

		if (!row) {
			return context.json({ error: `Block ${height} has not been indexed`, block: height }, 503);
		}

		const leafCount = height + 1;
		const initialFrontier: Hex[] = Array(TREE_DEPTH + 1).fill(ZERO_HASH);

		for (let level = 0; level <= TREE_DEPTH; level++) {
			if (Math.floor(leafCount / 2 ** level) % 2 === 1) {
				initialFrontier[level] = subtree(chain, height, level, Math.floor(leafCount / 2 ** level) - 1);
			}
		}

		const hashes = [1_000_000, 100_000, 10_000, 1_000, 100].map((interval) => {
			const checkpointHeight = Math.floor(height / interval) * interval;
			return subtree(chain, checkpointHeight, TREE_DEPTH, 0);
		});

		context.header("Cache-Control", "public, max-age=31536000, immutable");

		return context.json({ height, blockHash: bytesToHex(row.hash), initialFrontier, hashes });
	} catch (error) {
		if (error instanceof HTTPException) {
			return error.getResponse();
		}

		throw error;
	}
});

function subtree(chain: number, rootHeight: number, level: number, position: number): Hex {
	const leafCount = rootHeight + 1;
	const start = position * 2 ** level;

	if (start >= leafCount) {
		return EMPTY_HASHES[level]!;
	}

	const db = databases.get(chain)!;

	if (level === 0) {
		const row = db.prepare("SELECT hash FROM blocks WHERE number = ?").get(start) as { hash: Uint8Array } | undefined;

		if (!row) {
			throw new HTTPException(503, {
				res: Response.json({ error: `Block ${start} has not been indexed`, block: start }, { status: 503 }),
			});
		}

		return leafHash(chain, start, bytesToHex(row.hash));
	}

	const complete = start + 2 ** level <= leafCount;

	if (complete) {
		const cached = db.prepare("SELECT hash FROM merkle_nodes WHERE level = ? AND position = ?").get(level, position) as
			| { hash: Uint8Array }
			| undefined;

		if (cached) {
			return bytesToHex(cached.hash);
		}
	}

	const hash = parentHash(subtree(chain, rootHeight, level - 1, position * 2), subtree(chain, rootHeight, level - 1, position * 2 + 1));

	// Partial subtrees depend on rootHeight and must not share a cache key.
	if (complete) {
		db.prepare("INSERT INTO merkle_nodes (level, position, hash) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(
			level,
			position,
			hexToBytes(hash),
		);
	}

	return hash;
}
