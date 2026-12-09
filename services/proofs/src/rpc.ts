import type { Rpc } from "univo/rpc";
import { wss } from "univo/transport";
import { hexToNumber, type Hex } from "viem";

const ETHEREUM_URL = process.env.ETHEREUM_URL;

if (!ETHEREUM_URL) {
	throw new Error("ETHEREUM_URL is required");
}

const url = new URL(ETHEREUM_URL);

if (url.protocol !== "wss://") {
	throw new Error("ETHEREUM_URL must use wss://");
}

export const node = wss<Rpc>(ETHEREUM_URL);

export const chainId = hexToNumber((await node.request({ method: "eth_chainId", params: [] })) as Hex);
