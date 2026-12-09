import type { Rpc } from "univo/rpc";
import { http } from "univo/transport";
import { hexToNumber, type Hex } from "viem";

const ethereumUrl = process.env.ETHEREUM_URL;

if (!ethereumUrl) {
	throw new Error("ETHEREUM_URL is required");
}

const url = new URL(ethereumUrl);

if (url.protocol !== "http:" && url.protocol !== "https:") {
	throw new Error("ETHEREUM_URL must use HTTP or HTTPS");
}

export const node = http<Rpc>(ethereumUrl);

export const chainId = hexToNumber((await node.request({ method: "eth_chainId", params: [] })) as Hex);
