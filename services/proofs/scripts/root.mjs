#!/usr/bin/env node

/**
 * Independently reproduce a block-history Merkle root using only Node.js 24+
 * and an RPC you trust. No dependencies, indexer, or proof service are needed.
 *
 * Reads every block hash from genesis through --root (inclusive), checks the
 * chain and parent links, and constructs the fixed-depth Merkle tree locally.
 * Compare the resulting root with a published commitment to verify it without
 * trusting its publisher. The RPC's hashes and finality claims remain trusted;
 * this script does not verify consensus.
 *
 * Also outputs the unpadded frontier and tip hash needed for contract bootstrap
 * tooling.
 * --concurrency limits in-flight RPC requests (default: 16).
 *
 * node root.mjs --rpc https://YOUR_RPC --chain 1 --root 1000000 --concurrency 8
 */

import { parseArgs } from "node:util";

const { values } = parseArgs({
	options: {
		rpc: { type: "string" },
		chain: { type: "string" },
		root: { type: "string" },
		concurrency: { type: "string", default: "16" },
	},
});

const rpcUrl = values.rpc ?? process.env.ETHEREUM_URL;
const chain = integer("chain", values.chain);
const rootHeight = integer("root", values.root);
const concurrency = integer("concurrency", values.concurrency);

const DEPTH = 32;
const CAPACITY = 2 ** DEPTH;
const ZERO = Buffer.alloc(32);
const MASK = (1n << 64n) - 1n;
const ROTATIONS = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const ROUND_CONSTANTS = [
	0x0000000000000001n,
	0x0000000000008082n,
	0x800000000000808an,
	0x8000000080008000n,
	0x000000000000808bn,
	0x0000000080000001n,
	0x8000000080008081n,
	0x8000000000008009n,
	0x000000000000008an,
	0x0000000000000088n,
	0x0000000080008009n,
	0x000000008000000an,
	0x000000008000808bn,
	0x800000000000008bn,
	0x8000000000008089n,
	0x8000000000008003n,
	0x8000000000008002n,
	0x8000000000000080n,
	0x000000000000800an,
	0x800000008000000an,
	0x8000000080008081n,
	0x8000000000008080n,
	0x0000000080000001n,
	0x8000000080008008n,
];

// Ethereum Keccak-256, NOT NIST SHA3-256. Tree inputs are 65 or 97 bytes,
// so a single 136-byte rate block is sufficient.
function keccak256(input) {
	if (input.length >= 136) {
		throw new Error("Keccak input exceeds this script's single-block implementation");
	}

	const padded = Buffer.alloc(136);

	input.copy(padded);
	padded[input.length] = 0x01;
	padded[135] |= 0x80;

	const state = Array(25).fill(0n);

	for (let i = 0; i < 17; i++) {
		state[i] = padded.readBigUInt64LE(i * 8);
	}

	const columns = Array(5);
	const deltas = Array(5);
	const lanes = Array(25);
	const rotate = (value, bits) => ((value << BigInt(bits)) | (value >> BigInt(64 - bits))) & MASK;

	for (const constant of ROUND_CONSTANTS) {
		for (let x = 0; x < 5; x++) {
			columns[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
		}

		for (let x = 0; x < 5; x++) {
			deltas[x] = columns[(x + 4) % 5] ^ rotate(columns[(x + 1) % 5], 1);
		}

		for (let y = 0; y < 5; y++) {
			for (let x = 0; x < 5; x++) {
				const i = x + 5 * y;

				lanes[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(state[i] ^ deltas[x], ROTATIONS[i]);
			}
		}

		for (let y = 0; y < 5; y++) {
			for (let x = 0; x < 5; x++) {
				state[x + 5 * y] = lanes[x + 5 * y] ^ (~lanes[((x + 1) % 5) + 5 * y] & lanes[((x + 2) % 5) + 5 * y]);
			}
		}

		state[0] ^= constant;
	}

	const digest = Buffer.alloc(32);

	for (let i = 0; i < 4; i++) {
		digest.writeBigUInt64LE(state[i], i * 8);
	}

	return digest;
}

function integer(name, value) {
	if (!value || !/^(0|[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(Number(value))) {
		throw new Error(`Supply --${name} as a nonnegative safe decimal integer`);
	}

	return Number(value);
}

function uint256(value) {
	return Buffer.from(BigInt(value).toString(16).padStart(64, "0"), "hex");
}

function hex(bytes) {
	return `0x${bytes.toString("hex")}`;
}

function parent(left, right) {
	return keccak256(Buffer.concat([Buffer.from([1]), left, right]));
}

let requestId = 0;

async function rpc(method, params) {
	const id = ++requestId;

	const response = await fetch(rpcUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
		signal: AbortSignal.timeout(120_000),
	});

	if (!response.ok) {
		throw new Error(`${method}: HTTP ${response.status}`);
	}

	const body = await response.json();

	if (body.id !== id || body.error || body.result === null || body.result === undefined) {
		throw new Error(`${method}: ${body.error?.message ?? "Missing or invalid RPC response"}`);
	}

	return body.result;
}

async function main() {
	if (!rpcUrl || !["http:", "https:"].includes(new URL(rpcUrl).protocol)) {
		throw new Error("Supply an HTTP(S) RPC using --rpc or ETHEREUM_URL");
	}

	if (chain === 0 || rootHeight >= CAPACITY) {
		throw new Error("Require chain > 0 and 0 <= root < 2^32");
	}

	if (concurrency === 0) {
		throw new Error("--concurrency must be greater than zero");
	}

	// Catch accidental substitution of SHA3-256 or a broken Keccak implementation.
	if (hex(keccak256(Buffer.alloc(0))) !== "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470") {
		throw new Error("Keccak-256 self-check failed");
	}

	// Keep startup requests sequential so even --concurrency 1 is respected.
	const rpcChain = await rpc("eth_chainId", []);
	const finalized = await rpc("eth_getBlockByNumber", ["finalized", false]);
	const anchor = await rpc("eth_getBlockByNumber", [`0x${rootHeight.toString(16)}`, false]);

	if (BigInt(rpcChain) !== BigInt(chain)) {
		throw new Error(`RPC chain ${BigInt(rpcChain)} does not match --chain ${chain}`);
	}

	if (BigInt(finalized.number) < BigInt(rootHeight)) {
		throw new Error(`Root height ${rootHeight} is not finalized according to this RPC`);
	}

	if (BigInt(anchor.number) !== BigInt(rootHeight)) {
		throw new Error("RPC returned the wrong anchor height");
	}

	const empty = [ZERO];

	for (let level = 0; level < DEPTH; level++) {
		empty.push(parent(empty[level], empty[level]));
	}

	const frontier = Array(DEPTH + 1).fill(null);
	const chainBytes = uint256(chain);

	let previousHash = hex(ZERO);

	function append(subtreeHash, subtreeLevel) {
		let hash = subtreeHash;
		let level = subtreeLevel;

		while (frontier[level]) {
			hash = parent(frontier[level], hash);
			frontier[level] = null;
			level++;
		}

		frontier[level] = hash;
	}

	// Fetch a bounded window concurrently, but hash and append in block order.
	// No RPC batching extension or historical eth_getProof support is required.
	let nextProgress = 0;

	for (let start = 0; start <= rootHeight; start += concurrency) {
		const blocks = await Promise.all(
			Array.from({ length: Math.min(concurrency, rootHeight - start + 1) }, (_, offset) =>
				rpc("eth_getBlockByNumber", [`0x${(start + offset).toString(16)}`, false]),
			),
		);

		for (let offset = 0; offset < blocks.length; offset++) {
			const number = start + offset;
			const block = blocks[offset];

			if (
				BigInt(block.number) !== BigInt(number) ||
				!/^0x[0-9a-fA-F]{64}$/.test(block.hash) ||
				block.parentHash?.toLowerCase() !== previousHash.toLowerCase()
			) {
				throw new Error(`Missing, malformed, or disconnected block ${number}`);
			}

			const hash = Buffer.from(block.hash.slice(2), "hex");

			append(keccak256(Buffer.concat([Buffer.from([0]), chainBytes, uint256(number), hash])), 0);

			previousHash = block.hash;
		}

		const processed = start + blocks.length;

		if (processed >= nextProgress || processed === rootHeight + 1) {
			console.error(`Indexed ${processed} / ${rootHeight + 1} blocks`);
			nextProgress = processed + 10_000;
		}
	}

	if (previousHash.toLowerCase() !== anchor.hash.toLowerCase()) {
		throw new Error("History does not match the initial anchor");
	}

	const currentAnchor = await rpc("eth_getBlockByNumber", [`0x${rootHeight.toString(16)}`, false]);

	if (currentAnchor.hash.toLowerCase() !== previousHash.toLowerCase()) {
		throw new Error("Anchor changed during the run");
	}

	// Save the unpadded append frontier before filling the remaining tree with
	// aligned empty subtrees. Null slots correspond to zero bits in leafCount.
	const appendFrontier = frontier.map((hash) => (hash ? hex(hash) : null));
	let count = rootHeight + 1;

	while (count < CAPACITY) {
		let level = 0;

		while (level < DEPTH && count % 2 ** (level + 1) === 0) {
			level++;
		}

		append(empty[level], level);
		count += 2 ** level;
	}

	const root = hex(frontier[DEPTH]);

	console.log(
		JSON.stringify(
			{
				chain,
				rootHeight,
				root,
				leafCount: rootHeight + 1,
				frontier: appendFrontier,
				lastBlockHash: previousHash,
				finalizedAnchor: { height: Number(BigInt(finalized.number)), hash: finalized.hash },
			},
			null,
			2,
		),
	);
}

main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
