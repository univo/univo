// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Append-only commitments to this chain's block hashes.
/// @dev BLOCKHASH authenticates canonical ancestry, not finality. Bootstrap
/// inputs must be independently verified before deployment.
contract Proofs {
    uint256 private constant CAPACITY = 1 << 32;

    uint256 private tipHeight;
    bytes32 private tipHash;
    bytes32[33] private frontier;
    uint256[5] private rootHeights;
    bytes32[5] private rootHashes;
    mapping(uint256 => bytes32) private recoveryAnchors;

    uint256 private immutable bootstrapHeight;
    bytes32 private immutable bootstrapHash;
    bytes32[33] private bootstrapFrontier;
    bytes32[5] private bootstrapRoots;

    /// @param height Inclusive bootstrap height.
    /// @param blockHash Hash of the bootstrap tip.
    /// @param initialFrontier Unpadded, level-indexed frontier; unused slots are zero.
    /// @param hashes Roots at height rounded down to each checkpoint interval,
    /// ordered 1,000,000; 100,000; 10,000; 1,000; 100.
    constructor(uint256 height, bytes32 blockHash, bytes32[33] memory initialFrontier, bytes32[5] memory hashes) {
        require(height < CAPACITY && height < block.number, "Invalid bootstrap height");
        require(blockHash != bytes32(0), "Invalid bootstrap hash");

        uint256 count = height + 1;

        for (uint256 level; level <= 32; ++level) {
            require((count >> level) & 1 != 0 || initialFrontier[level] == bytes32(0), "Unused frontier slot");
        }

        bytes32 currentRoot = treeRoot(initialFrontier, count, emptyHashes());
        uint256 interval = 1_000_000;

        for (uint256 i; i < 5; ++i) {
            uint256 checkpointHeight = height / interval * interval;

            require(hashes[i] != bytes32(0), "Missing bootstrap root");

            if (checkpointHeight == height) {
                require(hashes[i] == currentRoot, "Bootstrap root mismatch");
            }

            for (uint256 j; j < i; ++j) {
                if (rootHeights[j] == checkpointHeight) {
                    require(hashes[j] == hashes[i], "Conflicting bootstrap roots");
                }
            }

            rootHeights[i] = checkpointHeight;
            interval /= 10;
        }

        tipHeight = height;
        tipHash = blockHash;
        frontier = initialFrontier;
        rootHashes = hashes;

        bootstrapHeight = height;
        bootstrapHash = blockHash;
        bootstrapFrontier = initialFrontier;
        bootstrapRoots = hashes;
    }

    /// @notice Return the original constructor arguments, unchanged by updates.
    function bootstrap()
        external
        view
        returns (uint256 height, bytes32 blockHash, bytes32[33] memory initialFrontier, bytes32[5] memory hashes)
    {
        return (bootstrapHeight, bootstrapHash, bootstrapFrontier, bootstrapRoots);
    }

    function roots() external view returns (uint256[5] memory heights, bytes32[5] memory hashes) {
        return (rootHeights, rootHashes);
    }

    function tip() external view returns (uint256 height, bytes32 blockHash) {
        return (tipHeight, tipHash);
    }

    /// @notice Append every missing block through the previous block using native BLOCKHASH.
    /// @dev All new blocks must be in the previous 256 blocks at execution time.
    /// BLOCKHASH authenticates canonical history, not finality.
    function update() external {
        uint256 height = block.number - 1;
        uint256 oldHeight = tipHeight;
        require(height > oldHeight, "Empty update");
        require(height < CAPACITY, "Tree full");
        require(block.number - oldHeight <= 257, "Anchor unavailable");

        uint256 length = height - oldHeight;
        bytes32[] memory hashes = new bytes32[](length);

        for (uint256 i; i < length; ++i) {
            hashes[i] = blockhash(height - i);
            require(hashes[i] != bytes32(0), "Anchor unavailable");
        }

        appendHashes(hashes, oldHeight, hashes[0]);
    }

    /// @notice Save sparse recovery anchors using headers ordered newest to oldest.
    /// @dev Start at a native BLOCKHASH or an existing recovery anchor. Preserve
    /// both ends so later transactions can walk backward, then append forward.
    /// Reorgs removing the native anchor also remove the transaction saving it.
    function checkpoint(bytes[] calldata headers) external {
        uint256 length = headers.length;
        require(length != 0, "Empty update");

        (, uint256 height) = readHeader(headers[0]);
        require(height > tipHeight && height < CAPACITY, "Invalid checkpoint height");
        require(length <= height - tipHeight, "Checkpoint below tip");

        bytes32 anchor = anchorAt(height);
        bytes32 expected = anchor;

        for (uint256 i; i < length; ++i) {
            require(keccak256(headers[i]) == expected, "Header hash mismatch");

            (bytes32 parent, uint256 number) = readHeader(headers[i]);
            require(number == height - i, "Header number mismatch");
            expected = parent;
        }

        uint256 boundary = height - length;

        if (boundary == tipHeight) {
            require(expected == tipHash, "Disconnected history");
        } else {
            recoveryAnchors[boundary] = expected;
        }

        recoveryAnchors[height] = anchor;
    }

    /// @notice Authenticate and append headers ordered newest to oldest.
    /// @dev The oldest supplied header must be tip + 1. The newest must match
    /// a native BLOCKHASH or a saved recovery anchor.
    function recover(bytes[] calldata headers) external {
        uint256 length = headers.length;
        require(length != 0, "Empty update");

        uint256 oldHeight = tipHeight;
        uint256 height = oldHeight + length;
        require(height < CAPACITY, "Tree full");
        bytes32 anchor = anchorAt(height);

        bytes32 expected = anchor;
        bytes32[] memory hashes = new bytes32[](length);

        for (uint256 i; i < length; ++i) {
            bytes calldata header = headers[i];
            bytes32 hash = keccak256(header);
            require(hash == expected, "Header hash mismatch");

            (bytes32 parent, uint256 number) = readHeader(header);
            require(number == height - i, "Header number mismatch");

            hashes[i] = hash;
            expected = parent;
        }

        require(expected == tipHash, "Disconnected history");

        appendHashes(hashes, oldHeight, anchor);
    }

    /// @dev Both update paths supply authenticated hashes ordered newest to oldest.
    function appendHashes(bytes32[] memory hashes, uint256 oldHeight, bytes32 anchor) private {
        uint256 length = hashes.length;
        uint256 height = oldHeight + length;
        bytes32[33] memory nodes = frontier;
        bytes32[33] memory empty = emptyHashes();

        for (uint256 i; i < length; ++i) {
            uint256 number = oldHeight + i + 1;
            bytes32 node = keccak256(abi.encodePacked(bytes1(0), block.chainid, number, hashes[length - i - 1]));
            uint256 count = number;
            uint256 level;

            while (count & 1 != 0) {
                node = parentHash(nodes[level], node);
                nodes[level] = bytes32(0);
                count >>= 1;
                ++level;
            }

            nodes[level] = node;

            if (number % 100 == 0) {
                bytes32 root = treeRoot(nodes, number + 1, empty);
                uint256 interval = 1_000_000;

                for (uint256 j; j < 5; ++j) {
                    if (number % interval == 0) {
                        rootHeights[j] = number;
                        rootHashes[j] = root;
                    }

                    interval /= 10;
                }
            }
        }

        for (uint256 level; level <= 32; ++level) {
            if (frontier[level] != nodes[level]) {
                frontier[level] = nodes[level];
            }
        }

        tipHeight = height;
        tipHash = anchor;
        delete recoveryAnchors[height];
    }

    function anchorAt(uint256 height) private view returns (bytes32 anchor) {
        require(height < block.number, "Anchor unavailable");

        if (block.number - height <= 256) {
            // Native canonical history takes precedence over cached history.
            anchor = blockhash(height);
        } else {
            anchor = recoveryAnchors[height];
        }

        require(anchor != bytes32(0), "Anchor unavailable");
    }

    function parentHash(bytes32 left, bytes32 right) private pure returns (bytes32) {
        return keccak256(abi.encodePacked(bytes1(0x01), left, right));
    }

    function emptyHashes() private pure returns (bytes32[33] memory empty) {
        for (uint256 level; level < 32; ++level) {
            empty[level + 1] = parentHash(empty[level], empty[level]);
        }
    }

    function treeRoot(bytes32[33] memory nodes, uint256 count, bytes32[33] memory empty)
        private
        pure
        returns (bytes32 node)
    {
        if (count == CAPACITY) {
            return nodes[32];
        }

        for (uint256 level; level < 32; ++level) {
            node = count & 1 != 0 ? parentHash(nodes[level], node) : parentHash(node, empty[level]);
            count >>= 1;
        }
    }

    /// @dev Only parentHash (field 0) and number (field 8) are decoded.
    /// The complete header, including fork-specific trailing fields, is hashed.
    function readHeader(bytes calldata header) private pure returns (bytes32 parent, uint256 number) {
        require(header.length != 0, "Empty header");
        uint256 prefix = uint8(header[0]);
        require(prefix >= 0xc0, "Expected RLP list");

        uint256 cursor;
        uint256 payloadLength;

        if (prefix <= 0xf7) {
            cursor = 1;
            payloadLength = prefix - 0xc0;
        } else {
            uint256 size = prefix - 0xf7;
            payloadLength = readLength(header, 1, size);
            require(payloadLength >= 56, "Noncanonical RLP list");
            cursor = 1 + size;
        }

        require(cursor + payloadLength == header.length, "Invalid RLP list length");

        for (uint256 field; field <= 8; ++field) {
            require(cursor < header.length, "Missing header field");
            prefix = uint8(header[cursor]);
            uint256 start;
            uint256 size;

            if (prefix < 0x80) {
                start = cursor;
                size = 1;
            } else if (prefix <= 0xb7) {
                start = cursor + 1;
                size = prefix - 0x80;
                require(start + size <= header.length, "Truncated RLP string");
                require(size != 1 || uint8(header[start]) >= 0x80, "Noncanonical RLP string");
            } else {
                require(prefix <= 0xbf, "Expected RLP string");
                uint256 lengthSize = prefix - 0xb7;
                size = readLength(header, cursor + 1, lengthSize);
                require(size >= 56, "Noncanonical RLP string");
                start = cursor + 1 + lengthSize;
            }

            require(start + size <= header.length, "Truncated RLP string");

            if (field == 0) {
                require(size == 32, "Invalid parent hash");

                assembly ("memory-safe") {
                    parent := calldataload(add(header.offset, start))
                }
            } else if (field == 8) {
                require(size <= 32, "Invalid block number");
                require(size == 0 || header[start] != bytes1(0), "Noncanonical block number");

                for (uint256 i; i < size; ++i) {
                    number = (number << 8) | uint8(header[start + i]);
                }
            }

            cursor = start + size;
        }
    }

    function readLength(bytes calldata data, uint256 start, uint256 size) private pure returns (uint256 length) {
        require(start + size <= data.length, "Truncated RLP length");
        require(data[start] != bytes1(0), "Noncanonical RLP length");

        for (uint256 i; i < size; ++i) {
            length = (length << 8) | uint8(data[start + i]);
        }
    }
}
