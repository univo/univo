import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { bytesToHex, hexToBytes, numberToHex, type Hex } from "viem";

import { chainId } from "./rpc.ts";
import { databases } from "./sqlite.ts";
import { indexer, proxy } from "./indexer.ts";
import { EMPTY_HASHES, leafHash, parentHash, TREE_DEPTH } from "./helpers.ts";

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
	return context.json({ error: "Failed to generate proof" }, 500);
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

		const boundaryHeight = Math.floor(finalizedHeight / 1_000_000) * 1_000_000;
		const recentHeight = Math.max(boundaryHeight, finalizedHeight - 511);

		if (rootHeight !== boundaryHeight && rootHeight < recentHeight) {
			return context.json(
				{
					error: `Requested root height ${rootHeight} is not available; use ${boundaryHeight} or a height from ${recentHeight} through ${finalizedHeight}`,
				},
				400,
			);
		}

		const leafCount = rootHeight + 1;

		function subtree(level: number, position: number): Hex {
			const start = position * 2 ** level;

			if (start >= leafCount) {
				return EMPTY_HASHES[level]!;
			}

			if (level === 0) {
				const row = db.prepare("SELECT hash FROM blocks WHERE number = ?").get(start) as { hash: Uint8Array } | undefined;

				if (!row) {
					throw new HTTPException(503, {
						res: context.json({ error: `Block ${start} has not been indexed`, block: start }, 503),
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

			const hash = parentHash(subtree(level - 1, position * 2), subtree(level - 1, position * 2 + 1));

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

		const row = db.prepare("SELECT hash FROM blocks WHERE number = ?").get(block) as { hash: Uint8Array } | undefined;

		if (!row) {
			return context.json({ error: `Block ${block} has not been indexed`, block }, 503);
		}

		const siblings: Hex[] = [];

		let position = block;

		for (let level = 0; level < TREE_DEPTH; level++) {
			const sibling = subtree(level, position % 2 === 0 ? position + 1 : position - 1);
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
