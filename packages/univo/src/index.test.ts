import { hexToNumber, numberToHex } from "viem";
import { expect, expectTypeOf, test } from "vitest";

import type { Event, Head } from ".";
import { defineAction, defineEvent, defineIndexer } from ".";
import { test_getBlock, test_metadataStorage } from "../tests/utils";

test.concurrent("correctly infers the event type", () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => {
			return block.eth_getBlockReceipts.map((receipt) => {
				return {
					receipt: receipt.blockHash,
				};
			});
		},
	});

	expectTypeOf(event).toEqualTypeOf<Event<{ receipt: `0x${string}` }>>();
});

test.concurrent("throws an error if an event with an invalid id is provided to the indexer", () => {
	const event = defineEvent({
		handler: () => [],
		id: "invalidchars()$%^#&!*&@!#",
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	expect(() =>
		defineIndexer({
			quiet: true,
			getBlock: test_getBlock,
			metadataStorage: test_metadataStorage(),
			events: [event],
			actions: [],
		}),
	).toThrowError("Invalid event id");
});

test.concurrent("throws an error if an action id contains a slash", () => {
	const event = defineEvent({
		id: "event",
		handler: () => [],
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const action = defineAction({ id: "invalid/action", event, handler: async () => {} });

	expect(() =>
		defineIndexer({
			quiet: true,
			getBlock: test_getBlock,
			metadataStorage: test_metadataStorage(),
			events: [event],
			actions: [action],
		}),
	).toThrowError("Invalid action id");
});

test.concurrent("throws an error if an action id is duplicated", () => {
	const event = defineEvent({
		id: "event",
		handler: () => [],
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const action = defineAction({ id: "action", event, handler: async () => {} });

	expect(() =>
		defineIndexer({
			quiet: true,
			getBlock: test_getBlock,
			metadataStorage: test_metadataStorage(),
			events: [event],
			actions: [action, defineAction({ id: "action", event, handler: async () => {} })],
		}),
	).toThrowError("Duplicate action id `action`.");
});

test.concurrent("safely handles getBlock returning null for eth_getBlockByNumber", async () => {
	const block = await test_getBlock({ chain: "0x1", number: "0x1" });
	let attempts = 0;

	async function getBlock() {
		attempts++;
		return attempts === 1 ? { ...block, eth_getBlockByNumber: null } : block;
	}

	const event = defineEvent({
		id: "event",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: () => [],
		storage: { upsert: async () => {}, delete: async () => {} },
	});
	const indexer = defineIndexer({
		quiet: true,
		getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});
	const head: Head = {
		chain: block.eth_chainId,
		hash: block.eth_getBlockByNumber.hash,
		number: block.eth_getBlockByNumber.number,
		parent_hash: block.eth_getBlockByNumber.parentHash,
	};

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [{ events: [event.id], head }],
	});

	expect(attempts).toBe(2);
	expect(response.results).toStrictEqual([
		{
			status: "ok",
			event_id: event.id,
			...head,
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("safely handles getBlock returning null for eth_getBlockReceipts", async () => {
	const block = await test_getBlock({ chain: "0x1", number: "0x1" });
	let attempts = 0;

	async function getBlock() {
		attempts++;
		return attempts === 1 ? { ...block, eth_getBlockReceipts: null } : block;
	}

	const event = defineEvent({
		id: "event",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: () => [],
		storage: { upsert: async () => {}, delete: async () => {} },
	});
	const indexer = defineIndexer({
		quiet: true,
		getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});
	const head: Head = {
		chain: block.eth_chainId,
		hash: block.eth_getBlockByNumber.hash,
		number: block.eth_getBlockByNumber.number,
		parent_hash: block.eth_getBlockByNumber.parentHash,
	};

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [{ events: [event.id], head }],
	});

	expect(attempts).toBe(2);
	expect(response.results).toStrictEqual([
		{
			status: "ok",
			event_id: event.id,
			...head,
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("retries blocks with invalid header hashes", async () => {
	const block = await test_getBlock({ chain: "0x1", number: "0x0" });
	let attempts = 0;
	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => {
			attempts++;
			return attempts === 1 ? { ...block, eth_getBlockByNumber: { ...block.eth_getBlockByNumber, timestamp: "0x1" } } : block;
		},
		metadataStorage: test_metadataStorage(),
		events: [],
		actions: [],
	});

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0x1"] })).resolves.toBe(0);
	expect(attempts).toBe(2);
});

test.concurrent("rejects missing fork fields in a block header", async () => {
	const block = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });
	// biome-ignore lint/performance/noDelete: <explanation>
	delete block.eth_getBlockByNumber.withdrawalsRoot;
	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => block,
		metadataStorage: test_metadataStorage(),
		events: [],
		actions: [],
	});

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0x1"] })).rejects.toThrow(
		"Block returned incomplete block header",
	);
});

test.concurrent("accepts provider chain id on pre-EIP-155 transactions", async () => {
	const block = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const transaction = block.eth_getBlockByNumber.transactions.find((transaction: any) => {
		return transaction.hash === "0xf931968671b52266f35beb799cc37e97cface21b624ff937044457ada3d1009d";
	});

	if (transaction === undefined) {
		throw new Error("Expected pre-EIP-155 transaction in fixture");
	}

	transaction.chainId = "0x1";

	const event = defineEvent({
		id: "event",
		handler: () => [],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => block,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["event"],
				head: {
					chain: block.eth_chainId,
					hash: block.eth_getBlockByNumber.hash,
					number: block.eth_getBlockByNumber.number,
					parent_hash: block.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "event",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("verifies an Arbitrum block containing an internal transaction", async () => {
	const block = await test_getBlock({
		chain: "0xa4b1",
		number: numberToHex(527266051),
	});

	expect(block.eth_getBlockByNumber.transactions[0].hash).toBe("0x6728c561b375ae55bffebef28dd7cc0c5d2ad067c96cb2068db526c242474be3");

	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => block,
		metadataStorage: test_metadataStorage(),
		events: [],
		actions: [],
	});

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0xa4b1"] })).resolves.toBe(527266051);
});

test.concurrent("verifies a Base block containing a post-Canyon deposit receipt", async () => {
	const block = await test_getBlock({
		chain: "0x2105",
		number: numberToHex(10000000),
	});

	expect(block.eth_getBlockReceipts[0].type).toBe("0x7e");
	expect(block.eth_getBlockReceipts[0].depositReceiptVersion).toBe("0x1");

	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => block,
		metadataStorage: test_metadataStorage(),
		events: [],
		actions: [],
	});

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0x2105"] })).resolves.toBe(10000000);
});

test.concurrent("skips transaction verification for unsupported transaction types", async () => {
	const block = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	block.eth_getBlockByNumber.transactions[0].type = "0x7f";

	const event = defineEvent({
		id: "event",
		handler: () => [],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: async () => block,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["event"],
				head: {
					chain: block.eth_chainId,
					hash: block.eth_getBlockByNumber.hash,
					number: block.eth_getBlockByNumber.number,
					parent_hash: block.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results[0]?.status).toBe("ok");
});

test.concurrent("public_writeUnfinalizedHead aborts repeated calls for the same block", async ({ expect }) => {
	const chainFinalizedHeight = 0;

	let count = 0;

	const event = defineEvent({
		id: "event",

		filters: [{ chain: 1, fromBlock: 0 }],

		handler: (block) => {
			count++;

			return [block.eth_getBlockByNumber.hash];
		},

		storage: {
			upsert: async () => {
				//
			},

			delete: async () => {
				//
			},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return await test_getBlock({ chain: "0x1", number: numberToHex(chainFinalizedHeight) });
			}

			return await test_getBlock(block);
		},
		events: [event],
		actions: [],
	});

	const block = await test_getBlock({ chain: "0x1", number: numberToHex(1) });

	// 1. Chain and indexer are finalised at 0

	const initialIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(initialIndexerFinalizedHeight).toBe(0);

	// 2. First request should write this block to both the metadata and storage

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: block.eth_chainId,
				hash: block.eth_getBlockByNumber.hash,
				number: block.eth_getBlockByNumber.number,
				parent_hash: block.eth_getBlockByNumber.parentHash,
			},
		],
	});

	// 3. Second request should hit the object storage precondition and not write to storage

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: block.eth_chainId,
				hash: block.eth_getBlockByNumber.hash,
				number: block.eth_getBlockByNumber.number,
				parent_hash: block.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(count).toBe(1);
});

test.concurrent("public_writeFinalizedHead aborts repeated calls for the same block", async ({ expect }) => {
	let chainFinalizedHeight = 0;

	const event = defineEvent({
		id: "event",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	let count = 0;

	const action = defineAction({
		id: "action",
		event,
		handler: async () => {
			count++;
		},
	});

	// Initialize the manifest before the chain advances.
	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return await test_getBlock({ chain: "0x1", number: numberToHex(chainFinalizedHeight) });
			}

			return await test_getBlock(block);
		},
		events: [event],
		actions: [action],
	});

	await indexer.request({ method: "public_getFinalizedHeight", params: ["0x1"] });

	chainFinalizedHeight = 1;

	const block = await test_getBlock({ chain: "0x1", number: numberToHex(1) });

	const head = {
		chain: block.eth_chainId,
		hash: block.eth_getBlockByNumber.hash,
		number: block.eth_getBlockByNumber.number,
		parent_hash: block.eth_getBlockByNumber.parentHash,
	};

	await indexer.request({ method: "public_writeFinalizedHeight", params: ["0x1"] });

	await Promise.all([
		indexer.request({ method: "public_writeFinalizedHead", params: [head] }),
		indexer.request({ method: "public_writeFinalizedHead", params: [head] }),
	]);

	await indexer.request({ method: "public_writeFinalizedHead", params: [head] });

	expect(count).toBe(1);
});

test.concurrent("public_writeUnfinalizedHead upserts events", async () => {
	const block9 = await test_getBlock({ chain: "0x1", number: numberToHex(9) });
	const block10 = await test_getBlock({ chain: "0x1", number: numberToHex(10) });

	const upserted: any[] = [];

	const event = defineEvent({
		id: "test",
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: {
			async upsert(events) {
				upserted.push(...events);
			},
			async delete() {},
		},
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return block9;
			}

			return block10;
		},
		events: [event],
		actions: [],
	});

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: "0x1",
				hash: block10.eth_getBlockByNumber.hash,
				number: block10.eth_getBlockByNumber.number,
				parent_hash: block10.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(upserted.length).toBe(1);
});

test.concurrent("public_writeUnfinalizedHead retries upsert errors", async () => {
	const block9 = await test_getBlock({ chain: "0x1", number: numberToHex(9) });
	const block10 = await test_getBlock({ chain: "0x1", number: numberToHex(10) });

	let count = 0;

	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: {
			async upsert() {
				if (count < 2) {
					count++;
					throw new Error();
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return block9;
			}

			return block10;
		},
		events: [event],
		actions: [],
	});

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: "0x1",
				hash: block10.eth_getBlockByNumber.hash,
				number: block10.eth_getBlockByNumber.number,
				parent_hash: block10.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(count).toEqual(2);
});

test.concurrent("public_writeUnfinalizedHead deduplicates events with the same storage adapter", async () => {
	const block9 = await test_getBlock({ chain: "0x1", number: numberToHex(9) });
	const block10 = await test_getBlock({ chain: "0x1", number: numberToHex(10) });

	let count = 0;
	let batch = [] as any[];

	const storage = {
		async upsert(events: any[]) {
			count++;
			batch = events;
		},
		async delete() {},
	};

	const event1 = defineEvent({
		storage,
		id: "event1",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [`event1-${block.eth_getBlockByNumber.hash}`],
	});

	const event2 = defineEvent({
		storage,
		id: "event2",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [`event2-${block.eth_getBlockByNumber.hash}`],
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return block9;
			}

			return block10;
		},
		events: [event1, event2],
		actions: [],
	});

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: "0x1",
				hash: block10.eth_getBlockByNumber.hash,
				number: block10.eth_getBlockByNumber.number,
				parent_hash: block10.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(count).toBe(1);

	expect(batch).toStrictEqual([
		"event1-0x4ff4a38b278ab49f7739d3a4ed4e12714386a9fdf72192f2e8f7da7822f10b4d",
		"event2-0x4ff4a38b278ab49f7739d3a4ed4e12714386a9fdf72192f2e8f7da7822f10b4d",
	]);
});

test.concurrent("public_writeUnfinalizedHead ignores finalized heads", async () => {
	// 1. Chain is finalised at 10
	// 2. Write finalized genesis block as unfinalized

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block10 = await test_getBlock({ chain: "0x1", number: numberToHex(10) });

	let upserted = false;

	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: () => {
			upserted = true;

			return [];
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return block10;
			}

			return block0;
		},
		events: [event],
		actions: [],
	});

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: block0.eth_chainId,
				hash: block0.eth_getBlockByNumber.hash,
				number: block0.eth_getBlockByNumber.number,
				parent_hash: block0.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(upserted).toBe(false);
});

test.concurrent("public_deleteReorganisedHead deletes events from reorganised blocks", async () => {
	let deleted = false;
	let upserted = false;

	const finalized = await test_getBlock({ chain: "0x1", number: numberToHex(26_544_847) });

	const reorganised = await test_getBlock({
		chain: "0x1",
		number: numberToHex(26_544_848),
		hash: "0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be",
	});

	const canonical = await test_getBlock({
		chain: "0x1",
		number: numberToHex(26_544_848),
		hash: "0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
	});

	expect(reorganised.eth_getBlockByNumber.hash).toBe("0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be");
	expect(canonical.eth_getBlockByNumber.hash).toBe("0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea");
	expect(reorganised.eth_getBlockByNumber.parentHash).toBe(finalized.eth_getBlockByNumber.hash);
	expect(canonical.eth_getBlockByNumber.parentHash).toBe(finalized.eth_getBlockByNumber.hash);

	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: {
			async upsert() {
				upserted = true;
			},
			async delete() {
				deleted = true;
			},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return finalized;
			}

			if (upserted === false) {
				return reorganised;
			}

			return canonical;
		},
		events: [event],
		actions: [],
	});

	await indexer.request({
		method: "public_writeUnfinalizedHead",
		params: [
			{
				chain: "0x1",
				hash: reorganised.eth_getBlockByNumber.hash,
				number: reorganised.eth_getBlockByNumber.number,
				parent_hash: reorganised.eth_getBlockByNumber.parentHash,
			},
		],
	});

	await indexer.request({
		method: "public_deleteReorganisedHead",
		params: [
			{
				chain: "0x1",
				hash: reorganised.eth_getBlockByNumber.hash,
				number: reorganised.eth_getBlockByNumber.number,
				parent_hash: reorganised.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(upserted).toBe(true);
	expect(deleted).toBe(true);
});

test.concurrent("public_deleteReorganisedHead never deletes events from canonical blocks", async () => {
	const block10 = await test_getBlock({ chain: "0x1", number: numberToHex(10) });

	let deleted = false;

	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: {
			async upsert() {
				//
			},
			async delete() {
				deleted = true;
			},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	await indexer.request({
		method: "public_deleteReorganisedHead",
		params: [
			{
				chain: "0x1",
				hash: block10.eth_getBlockByNumber.hash,
				number: block10.eth_getBlockByNumber.number,
				parent_hash: block10.eth_getBlockByNumber.parentHash,
			},
		],
	});

	expect(deleted).toBe(false);
});

test.concurrent("public_finalize accepts a mainnet block with an invalid EIP-7702 authorization", async () => {
	const number = 26268195;
	let chainFinalizedHeight = number - 1;

	const upserted: string[] = [];
	const finalized: string[] = [];
	const hash = "0xaec8420968abd74e70ef5b3099d6ba7baa3f069c4f718d7c4d729d591cffcb09";

	const event = defineEvent({
		id: "event",
		filters: [{ chain: 1, fromBlock: number }],
		handler: (block) => block.eth_getBlockByNumber.transactions.filter((tx) => tx.hash === hash).map((tx) => tx.hash),
		storage: {
			async upsert(events) {
				upserted.push(...events);
			},
			async delete() {},
		},
	});

	const action = defineAction({
		id: "action",
		event,
		handler: (hash) => {
			finalized.push(hash);
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		events: [event],
		actions: [action],
		metadataStorage: test_metadataStorage(),
		getBlock: (head) => {
			if (head.number === "finalized") {
				return test_getBlock({ ...head, number: numberToHex(chainFinalizedHeight) });
			}

			return test_getBlock(head);
		},
	});

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0x1"] })).resolves.toBe(number - 1);

	chainFinalizedHeight = number;

	await indexer.request({ method: "public_finalize", params: ["0x1"] });

	expect(upserted).toStrictEqual([hash]);
	expect(finalized).toStrictEqual([hash]);

	await expect(indexer.request({ method: "public_getFinalizedHeight", params: ["0x1"] })).resolves.toBe(number);
});

test.concurrent("public_finalize writes heads that were never processed", async () => {
	let chainFinalizedHeight = 0;

	const upserted: number[] = [];

	const event = defineEvent({
		id: "event",

		filters: [{ chain: 1, fromBlock: 0 }],

		handler: (block) => [hexToNumber(block.eth_getBlockByNumber.number)],

		storage: {
			async upsert(events) {
				upserted.push(...events);
			},
			async delete() {
				//
			},
		},
	});

	let invocations = 0;

	const action = defineAction({
		id: "action",

		event,

		handler: () => {
			invocations++;
		},
	});

	// 1. Chain and indexer are finalised at 0
	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return await test_getBlock({ chain: "0x1", number: numberToHex(chainFinalizedHeight) });
			}

			return await test_getBlock(block);
		},
		events: [event],
		actions: [action],
	});

	const initialIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(initialIndexerFinalizedHeight).toBe(0);

	// 2. Chain finalizes at 10

	chainFinalizedHeight = 10;

	// 3. Finalize indexer

	await indexer.request({ method: "public_finalize", params: ["0x1"] });

	expect(upserted).toStrictEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);

	const finalIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(finalIndexerFinalizedHeight).toBe(10);

	expect(invocations).toBe(10);
});

// We define an event and an action, process them as unfinalized, and then expect
// that when we finalize there is no more work to perform

test.concurrent("public_finalize skips heads already processed", async () => {
	let chainFinalizedHeight = 0;

	const upserted: number[] = [];

	const event = defineEvent({
		id: "event",

		filters: [{ chain: 1, fromBlock: 0 }],

		handler: (block) => [hexToNumber(block.eth_getBlockByNumber.number)],

		storage: {
			async upsert(events) {
				upserted.push(...events);
			},

			async delete() {
				//
			},
		},
	});

	let invocations = 0;

	const action = defineAction({
		id: "action",

		event,

		handler: async () => {
			invocations++;
		},
	});

	// 1. Chain and indexer are finalised at 0
	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return await test_getBlock({ chain: "0x1", number: numberToHex(chainFinalizedHeight) });
			}

			return await test_getBlock(block);
		},
		events: [event],
		actions: [action],
	});

	const initialIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(initialIndexerFinalizedHeight).toBe(0);

	// 2. Write 10 unfinalized heads

	const result = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

	const newHeads = await Promise.all(
		result.map(async (number) => {
			const block = await test_getBlock({
				chain: "0x1",
				number: numberToHex(number),
			});

			return {
				chain: block.eth_chainId,
				hash: block.eth_getBlockByNumber.hash,
				number: block.eth_getBlockByNumber.number,
				parent_hash: block.eth_getBlockByNumber.parentHash,
			};
		}),
	);

	for (const head of newHeads) {
		await indexer.request({
			method: "public_writeUnfinalizedHead",
			params: [head],
		});
	}

	// 3. Chain finalizes at 10

	chainFinalizedHeight = 10;

	// 4. Write 10 finalized heads

	await indexer.request({ method: "public_writeFinalizedHeight", params: ["0x1"] });

	for (const head of newHeads) {
		await indexer.request({
			method: "public_writeFinalizedHead",
			params: [head],
		});
	}

	// 5. Finalize indexer

	await indexer.request({ method: "public_finalize", params: ["0x1"] });

	expect(invocations).toBe(10);

	expect(upserted).toStrictEqual(result);

	const finalIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(finalIndexerFinalizedHeight).toBe(10);
});

test.concurrent("public_finalize deletes reorganised events", async () => {
	const initialHeight = 26_544_841;
	const finalHeight = 26_544_851;

	let count = 0;
	let chainFinalizedHeight = initialHeight;

	const processed: Record<`0x${string}`, true> = {};

	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.hash],
		storage: {
			async upsert(hashes) {
				for (const hash of hashes) {
					processed[hash] = true;
				}
			},
			async delete(hashes) {
				for (const hash of hashes) {
					delete processed[hash];
				}
			},
		},
	});

	// 1. Chain and indexer are finalised seven blocks before the reorg
	const indexer = defineIndexer({
		quiet: true,
		metadataStorage: test_metadataStorage(),
		getBlock: async (block) => {
			if (block.number === "finalized") {
				return await test_getBlock({
					chain: "0x1",
					number: numberToHex(chainFinalizedHeight),
				});
			}

			if (block.number === numberToHex(26_544_848)) {
				if (count === 0) {
					count++;

					return await test_getBlock({
						...block,
						hash: "0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be",
					});
				}

				return await test_getBlock({
					...block,
					hash: "0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
				});
			}

			return await test_getBlock(block);
		},
		events: [event],
		actions: [],
	});

	const initialIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(initialIndexerFinalizedHeight).toBe(initialHeight);

	// 2. Write 10 canonical unfinalized heads plus the orphan at the reorg height

	const reorganised: Head[] = [
		{
			chain: "0x1",
			number: numberToHex(26_544_842),
			hash: "0xa79b1f496b103dc69c12a312a7c9710673152056e993b018a02d7811cb8a3121",
			parent_hash: "0xdf86b1a6c2d7d0f43b1da06b14ac112f050e268d4051c2432641f66697daf1e7",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_843),
			hash: "0xbeae6dbe50d90793457b0575227b8aa1c01f6b82ad3bb28f457f489116b79d4a",
			parent_hash: "0xa79b1f496b103dc69c12a312a7c9710673152056e993b018a02d7811cb8a3121",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_844),
			hash: "0xb3f9f3ad00e9e3b1af3a0a174232627d73e9fe31a5222e3bc3a1f82c628ce9cd",
			parent_hash: "0xbeae6dbe50d90793457b0575227b8aa1c01f6b82ad3bb28f457f489116b79d4a",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_845),
			hash: "0xbc355b3d27ebe2249265ecf7b8b3d54fd471693ecd6ca1e512679a7dc8baeb81",
			parent_hash: "0xb3f9f3ad00e9e3b1af3a0a174232627d73e9fe31a5222e3bc3a1f82c628ce9cd",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_846),
			hash: "0xc508918f1b71a916f53dc2fc3d017b9baad37c1734a2b1b3e19e9c3e0a21e48a",
			parent_hash: "0xbc355b3d27ebe2249265ecf7b8b3d54fd471693ecd6ca1e512679a7dc8baeb81",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_847),
			hash: "0x473632d0fa91646549f678405d1b20eb15d950492da60508506a48eb921d7ce3",
			parent_hash: "0xc508918f1b71a916f53dc2fc3d017b9baad37c1734a2b1b3e19e9c3e0a21e48a",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_848), // Reorganised
			hash: "0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be",
			parent_hash: "0x473632d0fa91646549f678405d1b20eb15d950492da60508506a48eb921d7ce3",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_848), // Canonical
			hash: "0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
			parent_hash: "0x473632d0fa91646549f678405d1b20eb15d950492da60508506a48eb921d7ce3",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_849),
			hash: "0xfe62e3ce27f129031df905aee280a1fb8d8200498aca3205849aa774a235787b",
			parent_hash: "0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_850),
			hash: "0xf4cd7859680b95f9a7bc05bbea918d32d19747adfe81de2ad94a25dc6cf3ca48",
			parent_hash: "0xfe62e3ce27f129031df905aee280a1fb8d8200498aca3205849aa774a235787b",
		},
		{
			chain: "0x1",
			number: numberToHex(26_544_851),
			hash: "0xa7d378bd64f41a56a3242a8a84614e695a7e3f2b8391f51bdbc4d3805d943897",
			parent_hash: "0xf4cd7859680b95f9a7bc05bbea918d32d19747adfe81de2ad94a25dc6cf3ca48",
		},
	];

	for (const head of reorganised) {
		await indexer.request({
			method: "public_writeUnfinalizedHead",
			params: [head],
		});
	}

	expect(Object.keys(processed)).toStrictEqual([
		"0xa79b1f496b103dc69c12a312a7c9710673152056e993b018a02d7811cb8a3121",
		"0xbeae6dbe50d90793457b0575227b8aa1c01f6b82ad3bb28f457f489116b79d4a",
		"0xb3f9f3ad00e9e3b1af3a0a174232627d73e9fe31a5222e3bc3a1f82c628ce9cd",
		"0xbc355b3d27ebe2249265ecf7b8b3d54fd471693ecd6ca1e512679a7dc8baeb81",
		"0xc508918f1b71a916f53dc2fc3d017b9baad37c1734a2b1b3e19e9c3e0a21e48a",
		"0x473632d0fa91646549f678405d1b20eb15d950492da60508506a48eb921d7ce3",
		"0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be",
		"0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
		"0xfe62e3ce27f129031df905aee280a1fb8d8200498aca3205849aa774a235787b",
		"0xf4cd7859680b95f9a7bc05bbea918d32d19747adfe81de2ad94a25dc6cf3ca48",
		"0xa7d378bd64f41a56a3242a8a84614e695a7e3f2b8391f51bdbc4d3805d943897",
	]);

	expect(processed["0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be"]).toBe(true);
	expect(processed["0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea"]).toBe(true);

	// 3. Chain finalizes three blocks after the reorg

	chainFinalizedHeight = finalHeight;

	// 4. Finalize 10 canonical heads

	await indexer.request({ method: "public_finalize", params: ["0x1"] });

	expect(Object.keys(processed)).toStrictEqual([
		"0xa79b1f496b103dc69c12a312a7c9710673152056e993b018a02d7811cb8a3121",
		"0xbeae6dbe50d90793457b0575227b8aa1c01f6b82ad3bb28f457f489116b79d4a",
		"0xb3f9f3ad00e9e3b1af3a0a174232627d73e9fe31a5222e3bc3a1f82c628ce9cd",
		"0xbc355b3d27ebe2249265ecf7b8b3d54fd471693ecd6ca1e512679a7dc8baeb81",
		"0xc508918f1b71a916f53dc2fc3d017b9baad37c1734a2b1b3e19e9c3e0a21e48a",
		"0x473632d0fa91646549f678405d1b20eb15d950492da60508506a48eb921d7ce3",
		"0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea",
		"0xfe62e3ce27f129031df905aee280a1fb8d8200498aca3205849aa774a235787b",
		"0xf4cd7859680b95f9a7bc05bbea918d32d19747adfe81de2ad94a25dc6cf3ca48",
		"0xa7d378bd64f41a56a3242a8a84614e695a7e3f2b8391f51bdbc4d3805d943897",
	]);
	expect(processed["0x9f494c38fc84d5e619060aa917861152d7442789d964e5b0801c0f83865e39be"]).toBeUndefined();
	expect(processed["0xdf9ab5b974b71f33f4d4c44a845d0d695eaacbe092d4d895966767f089a6dcea"]).toBe(true);

	const finalIndexerFinalizedHeight = await indexer.request({
		method: "public_getFinalizedHeight",
		params: ["0x1"],
	});

	expect(finalIndexerFinalizedHeight).toBe(finalHeight);
});

test.concurrent("private_writeEvents indexes only the events requested", async () => {
	const upserted: any[] = [];
	let event2HandlerCalled = false;

	const event1 = defineEvent({
		id: "event1",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [`event1-${block.eth_getBlockByNumber.hash}`],
		storage: {
			async upsert(events) {
				upserted.push(...events);
			},
			async delete() {},
		},
	});

	const event2 = defineEvent({
		id: "event2",
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: { upsert: async () => {}, delete: async () => {} },
		handler: () => {
			event2HandlerCalled = true;
			return [];
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event1, event2],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["event1"],
				blocks: [block0],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			number: "0x0",
			event_id: "event1",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
	]);

	expect(upserted).toStrictEqual([`event1-${block0.eth_getBlockByNumber.hash}`]);
	expect(event2HandlerCalled).toBe(false);
});

test.concurrent("private_writeEvents deduplicates events with the same storage adapter", async () => {
	let count = 0;
	let batch = [] as any[];

	const storage = {
		async upsert(events: any[]) {
			count++;
			batch = events;
		},
		async delete() {},
	};

	const event1 = defineEvent({
		storage,
		id: "event1",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [`event1-${block.eth_getBlockByNumber.hash}`],
	});

	const event2 = defineEvent({
		storage,
		id: "event2",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [`event2-${block.eth_getBlockByNumber.hash}`],
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event1, event2],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["event1", "event2"],
				blocks: [block0],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			number: "0x0",
			event_id: "event1",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x0",
			event_id: "event2",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
	]);

	expect(count).toBe(1);

	expect(batch).toStrictEqual([`event1-${block0.eth_getBlockByNumber.hash}`, `event2-${block0.eth_getBlockByNumber.hash}`]);
});

test.concurrent("private_writeEvents records events", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [JSON.stringify(block)],
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block22994233],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			parent_hash: "0x669f942b62f752555953f31e89400cd95251691cf26f8ecdb220a91dd74fc1ee",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents ignores blocks outside the defined filter range", async () => {
	let handlerCalled = false;
	let upsertCalled = false;

	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 1, toBlock: 2 }],
		handler: () => {
			handlerCalled = true;
			return ["test"];
		},
		storage: {
			async upsert() {
				upsertCalled = true;
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ignored",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
	]);

	expect(upsertCalled).toBe(false);
	expect(handlerCalled).toBe(false);
});

test.concurrent("private_writeEvents ignores events not explicitly requested", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		storage: { upsert: async () => {}, delete: async () => {} },
		handler(block) {
			if (hexToNumber(block.eth_getBlockByNumber.number) === 1) {
				throw new Error("Test error message");
			}

			return [];
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test-random"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toEqual([]);
});

test.concurrent("private_writeEvents returns handler errors", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		storage: { upsert: async () => {}, delete: async () => {} },
		handler(block) {
			if (hexToNumber(block.eth_getBlockByNumber.number) === 1) {
				throw new Error("Test error message");
			}

			return [];
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "handler_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents returns errors thrown during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		storage: {
			async upsert() {
				throw new Error("Test error message");
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents retries upsert errors", async () => {
	let count = 0;

	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		storage: {
			async upsert() {
				count++;
				throw new Error("Test error message");
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "upsert_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);

	expect(count).toEqual(3);
});

test.concurrent("private_writeEvents only returns the handler error if both handler and upsert fail", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		handler: () => {
			throw new Error("Test error message");
		},
		storage: {
			async upsert() {
				throw new Error("Test error message");
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "handler_error",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "handler_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "handler_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents returns incomplete errors in handler", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => {
			// The following property exists on the type but isn't provided
			return [block.eth_getBlockByNumber.difficulty];
		},
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block1.eth_getBlockByNumber.hash,
							number: block1.eth_getBlockByNumber.number,
							parentHash: block1.eth_getBlockByNumber.parentHash,
						},
					},
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block2.eth_getBlockByNumber.hash,
							number: block2.eth_getBlockByNumber.number,
							parentHash: block2.eth_getBlockByNumber.parentHash,
						},
					},
				] as any,
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents returns swallowed incomplete errors in handler", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => {
			try {
				return [block.eth_getBlockByNumber.difficulty];
			} catch {
				// It's perfectly valid to ignore transformation errors like this, but we still need
				// to be able to detect when we have received an incomplete block

				return [];
			}
		},
		storage: { upsert: async () => {}, delete: async () => {} },
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block1.eth_getBlockByNumber.hash,
							number: block1.eth_getBlockByNumber.number,
							parentHash: block1.eth_getBlockByNumber.parentHash,
						},
					},
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block2.eth_getBlockByNumber.hash,
							number: block2.eth_getBlockByNumber.number,
							parentHash: block2.eth_getBlockByNumber.parentHash,
						},
					},
				] as any,
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents returns incomplete errors in upsert", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block],
		storage: {
			upsert: async (blocks) => {
				for (const block of blocks) {
					// The following property exists on the type but isn't provided
					block.eth_getBlockByNumber.difficulty;
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block1.eth_getBlockByNumber.hash,
							number: block1.eth_getBlockByNumber.number,
							parentHash: block1.eth_getBlockByNumber.parentHash,
						},
					},
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block2.eth_getBlockByNumber.hash,
							number: block2.eth_getBlockByNumber.number,
							parentHash: block2.eth_getBlockByNumber.parentHash,
						},
					},
				] as any,
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents returns swallowed incomplete errors in upsert", async () => {
	const event = defineEvent({
		id: "test",
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block],
		storage: {
			upsert: async (blocks) => {
				try {
					for (const block of blocks) {
						block.eth_getBlockByNumber.difficulty;
					}
				} catch {
					//
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block1.eth_getBlockByNumber.hash,
							number: block1.eth_getBlockByNumber.number,
							parentHash: block1.eth_getBlockByNumber.parentHash,
						},
					},
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							hash: block2.eth_getBlockByNumber.hash,
							number: block2.eth_getBlockByNumber.number,
							parentHash: block2.eth_getBlockByNumber.parentHash,
						},
					},
				] as any,
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "incomplete_error",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents doesn't return an error when accessing a provided null property", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.difficulty],
	});

	const indexer = defineIndexer({
		quiet: false,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							number: "0x1",
							difficulty: null,
							hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
							parentHash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
						},
					},
					{
						eth_chainId: "0x1",
						eth_getBlockByNumber: {
							number: "0x2",
							difficulty: null,
							hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
							parentHash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
						},
					},
				] as any,
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEvents never upserts if handler returns empty event list", async () => {
	const event = defineEvent({
		id: "test",
		handler: () => [],
		filters: [{ chain: 1, fromBlock: 0, toBlock: 2 }],
		storage: {
			async upsert() {
				throw new Error("Test error message");
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		actions: [],
		events: [event],
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });
	const block1 = await test_getBlock({ chain: "0x1", number: numberToHex(1) });
	const block2 = await test_getBlock({ chain: "0x1", number: numberToHex(2) });

	const response = await indexer.request({
		method: "private_writeEvents",
		params: [
			{
				events: ["test"],
				blocks: [block0, block1, block2],
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			number: "0x0",
			event_id: "test",
			hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			parent_hash: "0x0000000000000000000000000000000000000000000000000000000000000000",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x1",
			event_id: "test",
			hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			parent_hash: "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
			created_at: expect.any(Number),
		},
		{
			status: "ok",
			chain: "0x1",
			number: "0x2",
			event_id: "test",
			hash: "0xb495a1d7e6663152ae92708da4843337b958146015a2802f4193a410044698c9",
			parent_hash: "0x88e96d4537bea4d9c05d12549907b32561d3bf31f45aae734cdc119f13406cb6",
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEventsAndGetKeys indexes only the events requested", async () => {
	const upserted: any[] = [];
	let event2HandlerCalled = false;

	const event1 = defineEvent({
		id: "event1",
		handler: (block) => [`event1-${block.eth_getBlockByNumber.hash}`],
		storage: {
			async upsert(events) {
				upserted.push(...events);
			},
			async delete() {},
		},
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const event2 = defineEvent({
		id: "event2",
		handler: () => {
			event2HandlerCalled = true;
			return [];
		},
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event1, event2],
		actions: [],
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["event1"],
				head: {
					chain: "0x1",
					hash: block0.eth_getBlockByNumber.hash,
					number: block0.eth_getBlockByNumber.number,
					parent_hash: block0.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "event1",
			number: "0x0",
			hash: expect.any(String),
			parent_hash: expect.any(String),
			created_at: expect.any(Number),
		},
	]);

	expect(upserted).toStrictEqual([`event1-${block0.eth_getBlockByNumber.hash}`]);
	expect(event2HandlerCalled).toBe(false);
});

test.concurrent("private_writeEventsAndGetKeys never upserts if handler returns empty event list", async () => {
	const event = defineEvent({
		id: "test",
		handler: () => [],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert() {
				throw new Error("Test error message");
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block0 = await test_getBlock({ chain: "0x1", number: numberToHex(0) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block0.eth_getBlockByNumber.hash,
					number: block0.eth_getBlockByNumber.number,
					parent_hash: block0.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x0",
			hash: expect.any(String),
			parent_hash: expect.any(String),
			created_at: expect.any(Number),
		},
	]);
});

test.concurrent("private_writeEventsAndGetKeys records minimum keys from matching filters", async () => {
	const event = defineEvent({
		id: "test",
		handler: () => [],
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records block keys during handler", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [block.eth_getBlockByNumber.baseFeePerGas],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.baseFeePerGas",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records transaction keys during handler", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler(block) {
			return block.eth_getBlockByNumber.transactions.map((transaction) => {
				return transaction.from;
			});
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records withdrawals keys during handler", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler(block) {
			return (block.eth_getBlockByNumber.withdrawals || []).map((withdrawal) => {
				return withdrawal.address;
			});
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records receipt keys during handler", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler(block) {
			return block.eth_getBlockReceipts.map((receipt) => {
				return receipt.from;
			});
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/from",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records log keys during handler", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler(block) {
			return block.eth_getBlockReceipts.flatMap((receipt) => {
				return receipt.logs.map((log) => {
					return log.address;
				});
			});
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records block keys during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockByNumber.hash;
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records transaction keys during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockByNumber.transactions.map((transaction: any) => {
						transaction.from;
					});
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records withdrawal keys during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockByNumber.withdrawals?.map((withdrawal: any) => {
						withdrawal.address;
					});
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records receipt keys during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockReceipts.map((receipt: any) => {
						receipt.from;
					});
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/from",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records log keys during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockReceipts.flatMap((receipt: any) => {
						receipt.logs.map((log: any) => {
							log.address;
						});
					});
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full block when using JSON.stringify", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [JSON.stringify(block)],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId",
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
		"eth_getBlockByNumber.sha3Uncles",
		"eth_getBlockByNumber.miner",
		"eth_getBlockByNumber.stateRoot",
		"eth_getBlockByNumber.transactionsRoot",
		"eth_getBlockByNumber.receiptsRoot",
		"eth_getBlockByNumber.logsBloom",
		"eth_getBlockByNumber.difficulty",
		"eth_getBlockByNumber.gasLimit",
		"eth_getBlockByNumber.gasUsed",
		"eth_getBlockByNumber.timestamp",
		"eth_getBlockByNumber.extraData",
		"eth_getBlockByNumber.mixHash",
		"eth_getBlockByNumber.nonce",
		"eth_getBlockByNumber.baseFeePerGas",
		"eth_getBlockByNumber.withdrawalsRoot",
		"eth_getBlockByNumber.blobGasUsed",
		"eth_getBlockByNumber.excessBlobGas",
		"eth_getBlockByNumber.parentBeaconBlockRoot",
		"eth_getBlockByNumber.requestsHash",
		"eth_getBlockByNumber.size",
		"eth_getBlockByNumber.uncles",
		"eth_getBlockByNumber.transactions/type",
		"eth_getBlockByNumber.transactions/chainId",
		"eth_getBlockByNumber.transactions/nonce",
		"eth_getBlockByNumber.transactions/gas",
		"eth_getBlockByNumber.transactions/maxFeePerGas",
		"eth_getBlockByNumber.transactions/maxPriorityFeePerGas",
		"eth_getBlockByNumber.transactions/to",
		"eth_getBlockByNumber.transactions/value",
		"eth_getBlockByNumber.transactions/input",
		"eth_getBlockByNumber.transactions/r",
		"eth_getBlockByNumber.transactions/s",
		"eth_getBlockByNumber.transactions/yParity",
		"eth_getBlockByNumber.transactions/v",
		"eth_getBlockByNumber.transactions/hash",
		"eth_getBlockByNumber.transactions/blockHash",
		"eth_getBlockByNumber.transactions/blockNumber",
		"eth_getBlockByNumber.transactions/transactionIndex",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.transactions/gasPrice",
		"eth_getBlockByNumber.transactions/accessList/address",
		"eth_getBlockByNumber.transactions/accessList/storageKeys",
		"eth_getBlockByNumber.transactions/blobVersionedHashes",
		"eth_getBlockByNumber.transactions/maxFeePerBlobGas",
		"eth_getBlockByNumber.withdrawals/index",
		"eth_getBlockByNumber.withdrawals/validatorIndex",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.withdrawals/amount",
		"eth_getBlockReceipts/type",
		"eth_getBlockReceipts/status",
		"eth_getBlockReceipts/cumulativeGasUsed",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockReceipts/logsBloom",
		"eth_getBlockReceipts/transactionHash",
		"eth_getBlockReceipts/transactionIndex",
		"eth_getBlockReceipts/blockHash",
		"eth_getBlockReceipts/blockNumber",
		"eth_getBlockReceipts/gasUsed",
		"eth_getBlockReceipts/effectiveGasPrice",
		"eth_getBlockReceipts/from",
		"eth_getBlockReceipts/to",
		"eth_getBlockReceipts/contractAddress",
		"eth_getBlockReceipts/blobGasUsed",
		"eth_getBlockReceipts/blobGasPrice",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full transactions when using JSON.stringify", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [JSON.stringify(block.eth_getBlockByNumber.transactions)],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.transactions/type",
		"eth_getBlockByNumber.transactions/chainId",
		"eth_getBlockByNumber.transactions/nonce",
		"eth_getBlockByNumber.transactions/gas",
		"eth_getBlockByNumber.transactions/maxFeePerGas",
		"eth_getBlockByNumber.transactions/maxPriorityFeePerGas",
		"eth_getBlockByNumber.transactions/to",
		"eth_getBlockByNumber.transactions/value",
		"eth_getBlockByNumber.transactions/input",
		"eth_getBlockByNumber.transactions/r",
		"eth_getBlockByNumber.transactions/s",
		"eth_getBlockByNumber.transactions/yParity",
		"eth_getBlockByNumber.transactions/v",
		"eth_getBlockByNumber.transactions/hash",
		"eth_getBlockByNumber.transactions/blockHash",
		"eth_getBlockByNumber.transactions/blockNumber",
		"eth_getBlockByNumber.transactions/transactionIndex",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.transactions/gasPrice",
		"eth_getBlockByNumber.transactions/accessList/address",
		"eth_getBlockByNumber.transactions/accessList/storageKeys",
		"eth_getBlockByNumber.transactions/blobVersionedHashes",
		"eth_getBlockByNumber.transactions/maxFeePerBlobGas",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full withdrawals when using JSON.stringify", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [JSON.stringify(block.eth_getBlockByNumber.withdrawals)],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.withdrawals/index",
		"eth_getBlockByNumber.withdrawals/validatorIndex",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.withdrawals/amount",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full receipts when using JSON.stringify", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler: (block) => [JSON.stringify(block.eth_getBlockReceipts)],
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/type",
		"eth_getBlockReceipts/status",
		"eth_getBlockReceipts/cumulativeGasUsed",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockReceipts/logsBloom",
		"eth_getBlockReceipts/transactionHash",
		"eth_getBlockReceipts/transactionIndex",
		"eth_getBlockReceipts/blockHash",
		"eth_getBlockReceipts/blockNumber",
		"eth_getBlockReceipts/gasUsed",
		"eth_getBlockReceipts/effectiveGasPrice",
		"eth_getBlockReceipts/from",
		"eth_getBlockReceipts/to",
		"eth_getBlockReceipts/contractAddress",
		"eth_getBlockReceipts/blobGasUsed",
		"eth_getBlockReceipts/blobGasPrice",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full receipt logs when using JSON.stringify", async () => {
	const event = defineEvent({
		id: "test",
		storage: { upsert: async () => {}, delete: async () => {} },
		filters: [{ chain: 1, fromBlock: 0 }],
		handler(block) {
			return block.eth_getBlockReceipts.map((receipt) => {
				return JSON.stringify(receipt.logs);
			});
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full blocks during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					JSON.stringify(block);
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId",
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
		"eth_getBlockByNumber.sha3Uncles",
		"eth_getBlockByNumber.miner",
		"eth_getBlockByNumber.stateRoot",
		"eth_getBlockByNumber.transactionsRoot",
		"eth_getBlockByNumber.receiptsRoot",
		"eth_getBlockByNumber.logsBloom",
		"eth_getBlockByNumber.difficulty",
		"eth_getBlockByNumber.gasLimit",
		"eth_getBlockByNumber.gasUsed",
		"eth_getBlockByNumber.timestamp",
		"eth_getBlockByNumber.extraData",
		"eth_getBlockByNumber.mixHash",
		"eth_getBlockByNumber.nonce",
		"eth_getBlockByNumber.baseFeePerGas",
		"eth_getBlockByNumber.withdrawalsRoot",
		"eth_getBlockByNumber.blobGasUsed",
		"eth_getBlockByNumber.excessBlobGas",
		"eth_getBlockByNumber.parentBeaconBlockRoot",
		"eth_getBlockByNumber.requestsHash",
		"eth_getBlockByNumber.size",
		"eth_getBlockByNumber.uncles",
		"eth_getBlockByNumber.transactions/type",
		"eth_getBlockByNumber.transactions/chainId",
		"eth_getBlockByNumber.transactions/nonce",
		"eth_getBlockByNumber.transactions/gas",
		"eth_getBlockByNumber.transactions/maxFeePerGas",
		"eth_getBlockByNumber.transactions/maxPriorityFeePerGas",
		"eth_getBlockByNumber.transactions/to",
		"eth_getBlockByNumber.transactions/value",
		"eth_getBlockByNumber.transactions/input",
		"eth_getBlockByNumber.transactions/r",
		"eth_getBlockByNumber.transactions/s",
		"eth_getBlockByNumber.transactions/yParity",
		"eth_getBlockByNumber.transactions/v",
		"eth_getBlockByNumber.transactions/hash",
		"eth_getBlockByNumber.transactions/blockHash",
		"eth_getBlockByNumber.transactions/blockNumber",
		"eth_getBlockByNumber.transactions/transactionIndex",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.transactions/gasPrice",
		"eth_getBlockByNumber.transactions/accessList/address",
		"eth_getBlockByNumber.transactions/accessList/storageKeys",
		"eth_getBlockByNumber.transactions/blobVersionedHashes",
		"eth_getBlockByNumber.transactions/maxFeePerBlobGas",
		"eth_getBlockByNumber.withdrawals/index",
		"eth_getBlockByNumber.withdrawals/validatorIndex",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.withdrawals/amount",
		"eth_getBlockReceipts/type",
		"eth_getBlockReceipts/status",
		"eth_getBlockReceipts/cumulativeGasUsed",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockReceipts/logsBloom",
		"eth_getBlockReceipts/transactionHash",
		"eth_getBlockReceipts/transactionIndex",
		"eth_getBlockReceipts/blockHash",
		"eth_getBlockReceipts/blockNumber",
		"eth_getBlockReceipts/gasUsed",
		"eth_getBlockReceipts/effectiveGasPrice",
		"eth_getBlockReceipts/from",
		"eth_getBlockReceipts/to",
		"eth_getBlockReceipts/contractAddress",
		"eth_getBlockReceipts/blobGasUsed",
		"eth_getBlockReceipts/blobGasPrice",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full transactions during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					JSON.stringify(block.eth_getBlockByNumber.transactions);
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.transactions/type",
		"eth_getBlockByNumber.transactions/chainId",
		"eth_getBlockByNumber.transactions/nonce",
		"eth_getBlockByNumber.transactions/gas",
		"eth_getBlockByNumber.transactions/maxFeePerGas",
		"eth_getBlockByNumber.transactions/maxPriorityFeePerGas",
		"eth_getBlockByNumber.transactions/to",
		"eth_getBlockByNumber.transactions/value",
		"eth_getBlockByNumber.transactions/input",
		"eth_getBlockByNumber.transactions/r",
		"eth_getBlockByNumber.transactions/s",
		"eth_getBlockByNumber.transactions/yParity",
		"eth_getBlockByNumber.transactions/v",
		"eth_getBlockByNumber.transactions/hash",
		"eth_getBlockByNumber.transactions/blockHash",
		"eth_getBlockByNumber.transactions/blockNumber",
		"eth_getBlockByNumber.transactions/transactionIndex",
		"eth_getBlockByNumber.transactions/from",
		"eth_getBlockByNumber.transactions/gasPrice",
		"eth_getBlockByNumber.transactions/accessList/address",
		"eth_getBlockByNumber.transactions/accessList/storageKeys",
		"eth_getBlockByNumber.transactions/blobVersionedHashes",
		"eth_getBlockByNumber.transactions/maxFeePerBlobGas",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full withdrawals during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					JSON.stringify(block.eth_getBlockByNumber.withdrawals);
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockByNumber.withdrawals/index",
		"eth_getBlockByNumber.withdrawals/validatorIndex",
		"eth_getBlockByNumber.withdrawals/address",
		"eth_getBlockByNumber.withdrawals/amount",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full receipts during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					JSON.stringify(block.eth_getBlockReceipts);
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/type",
		"eth_getBlockReceipts/status",
		"eth_getBlockReceipts/cumulativeGasUsed",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockReceipts/logsBloom",
		"eth_getBlockReceipts/transactionHash",
		"eth_getBlockReceipts/transactionIndex",
		"eth_getBlockReceipts/blockHash",
		"eth_getBlockReceipts/blockNumber",
		"eth_getBlockReceipts/gasUsed",
		"eth_getBlockReceipts/effectiveGasPrice",
		"eth_getBlockReceipts/from",
		"eth_getBlockReceipts/to",
		"eth_getBlockReceipts/contractAddress",
		"eth_getBlockReceipts/blobGasUsed",
		"eth_getBlockReceipts/blobGasPrice",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys records full receipt logs during upsert", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					block.eth_getBlockReceipts.map((receipt: any) => {
						JSON.stringify(receipt.logs);
					});
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId", //
		"eth_getBlockByNumber.number",
		"eth_getBlockReceipts/logs/address",
		"eth_getBlockReceipts/logs/topics",
		"eth_getBlockReceipts/logs/data",
		"eth_getBlockReceipts/logs/blockHash",
		"eth_getBlockReceipts/logs/blockNumber",
		"eth_getBlockReceipts/logs/blockTimestamp",
		"eth_getBlockReceipts/logs/transactionHash",
		"eth_getBlockReceipts/logs/transactionIndex",
		"eth_getBlockReceipts/logs/logIndex",
		"eth_getBlockReceipts/logs/removed",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});

test.concurrent("private_writeEventsAndGetKeys returns accessed properties that are undefined", async () => {
	const event = defineEvent({
		id: "test",
		handler: (block) => [block],
		filters: [{ chain: 1, fromBlock: 0 }],
		storage: {
			async upsert(batch) {
				for (const block of batch) {
					(block as any).anotherPropertyThatDoesntExist;
					(block.eth_getBlockByNumber as any).propertyThatIsCurrentlyUndefined;
				}
			},
			async delete() {},
		},
	});

	const indexer = defineIndexer({
		quiet: true,
		getBlock: test_getBlock,
		metadataStorage: test_metadataStorage(),
		events: [event],
		actions: [],
	});

	const block22994233 = await test_getBlock({ chain: "0x1", number: numberToHex(22994233) });

	const response = await indexer.request({
		method: "private_writeEventsAndGetKeys",
		params: [
			{
				events: ["test"],
				head: {
					chain: "0x1",
					hash: block22994233.eth_getBlockByNumber.hash,
					number: block22994233.eth_getBlockByNumber.number,
					parent_hash: block22994233.eth_getBlockByNumber.parentHash,
				},
			},
		],
	});

	expect(response.results).toStrictEqual([
		{
			status: "ok",
			chain: "0x1",
			event_id: "test",
			number: "0x15edd39",
			parent_hash: expect.any(String),
			hash: "0x0393419cabd72fe7736c333bed50df0d4c616c6be1f4d2048adb29643112d9ad",
			created_at: expect.any(Number),
		},
	]);

	expect(response.keys).toStrictEqual([
		"eth_chainId",
		"eth_getBlockByNumber.number",
		"anotherPropertyThatDoesntExist",
		"eth_getBlockByNumber.propertyThatIsCurrentlyUndefined",
		"eth_getBlockByNumber.hash",
		"eth_getBlockByNumber.parentHash",
	]);
});
