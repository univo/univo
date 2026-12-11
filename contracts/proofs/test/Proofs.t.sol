// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Proofs} from "../src/Proofs.sol";

interface Vm {
    function roll(uint256 height) external;
    function setBlockhash(uint256 height, bytes32 hash) external;
    function expectRevert(bytes calldata reason) external;
    function snapshotState() external returns (uint256);
    function revertToState(uint256 snapshot) external returns (bool);
}

contract ProofsTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant GENESIS = keccak256("genesis");

    event log_named_uint(string name, uint256 value);

    function testBootstrap() public {
        Proofs proofs = deploy(0);
        (uint256 height, bytes32 hash) = proofs.tip();
        require(height == 0 && hash == GENESIS, "Wrong tip");

        (uint256[5] memory heights, bytes32[5] memory hashes) = proofs.roots();

        for (uint256 i; i < 5; ++i) {
            require(heights[i] == 0 && hashes[i] == referenceRoot(new bytes32[](0)), "Wrong genesis root");
        }
    }

    function testBootstrapArgumentsRemainUnchanged() public {
        Proofs proofs = deploy(0);
        (uint256 height, bytes32 hash, bytes32[33] memory nodes, bytes32[5] memory roots) = proofs.bootstrap();
        require(height == 0 && hash == GENESIS, "Wrong bootstrap tip");
        require(
            nodes[0] == keccak256(abi.encodePacked(bytes1(0), block.chainid, uint256(0), GENESIS)), "Wrong frontier"
        );

        for (uint256 level = 1; level <= 32; ++level) {
            require(nodes[level] == bytes32(0), "Wrong unused bootstrap slot");
        }

        for (uint256 i; i < 5; ++i) {
            require(roots[i] == referenceRoot(new bytes32[](0)), "Wrong bootstrap root");
        }

        bytes32 original = keccak256(abi.encode(height, hash, nodes, roots));
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 100, GENESIS);
        vm.setBlockhash(100, hashes[99]);
        proofs.checkpoint(slice(headers, 0, 50));
        proofs.recover(headers);

        (height, hash, nodes, roots) = proofs.bootstrap();
        require(keccak256(abi.encode(height, hash, nodes, roots)) == original, "Bootstrap arguments changed");
        (height,) = proofs.tip();
        require(height == 100, "Tip did not advance");
    }

    function testAppendAndCheckpoint() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 101, GENESIS);
        vm.setBlockhash(101, hashes[100]);
        proofs.recover(headers);

        (uint256 height, bytes32 hash) = proofs.tip();
        require(height == 101 && hash == hashes[100], "Wrong appended tip");

        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();
        bytes32[] memory covered = new bytes32[](100);

        for (uint256 i; i < 100; ++i) {
            covered[i] = hashes[i];
        }

        require(heights[4] == 100 && roots[4] == referenceRoot(covered), "Wrong checkpoint root");
        require(heights[3] == 0, "Unexpected checkpoint");

        (headers, hashes) = history(101, 99, hash);
        vm.setBlockhash(200, hashes[98]);
        proofs.recover(headers);
        (heights,) = proofs.roots();
        require(heights[4] == 200, "Second update failed");
    }

    function testCrossEveryInterval() public {
        Proofs proofs = deploy(999_999);
        (bytes[] memory headers, bytes32[] memory hashes) = history(999_999, 1, GENESIS);
        vm.setBlockhash(1_000_000, hashes[0]);
        proofs.recover(headers);

        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();

        for (uint256 i; i < 5; ++i) {
            require(heights[i] == 1_000_000 && roots[i] == roots[0], "Checkpoint not captured");
        }
    }

    function testGapBeyondBlockhashWindow() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 1_000, GENESIS);
        vm.roll(1_001);
        vm.setBlockhash(1_000, hashes[999]);
        proofs.recover(headers);

        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();
        require(heights[3] == 1_000 && heights[4] == 1_000, "Wrong thousand checkpoint");
        require(roots[3] == referenceRoot(hashes) && roots[4] == roots[3], "Wrong thousand root");
    }

    function testFuzzBatchPartition(uint8 splitSeed) public {
        uint256 split = uint256(splitSeed) % 99 + 1;
        Proofs atomic = deploy(0);
        Proofs partitioned = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 100, GENESIS);
        vm.setBlockhash(100, hashes[99]);
        atomic.recover(headers);

        bytes[] memory first = new bytes[](split);
        bytes[] memory second = new bytes[](100 - split);

        for (uint256 i; i < split; ++i) {
            first[i] = headers[100 - split + i];
        }

        for (uint256 i; i < second.length; ++i) {
            second[i] = headers[i];
        }

        vm.setBlockhash(split, hashes[split - 1]);
        partitioned.recover(first);
        partitioned.recover(second);

        (, bytes32[5] memory atomicRoots) = atomic.roots();
        (, bytes32[5] memory partitionedRoots) = partitioned.roots();
        require(atomicRoots[4] == partitionedRoots[4], "Batch partition changed root");
        require(atomicRoots[4] == referenceRoot(hashes), "Independent root mismatch");
    }

    function testRejectEmpty() public {
        Proofs proofs = deploy(0);
        vm.expectRevert(bytes("Empty update"));
        proofs.recover(new bytes[](0));
    }

    function testRecoveryAfterAnchorsExpire() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 300, GENESIS);
        vm.roll(301);
        vm.setBlockhash(300, hashes[299]);

        proofs.checkpoint(slice(headers, 0, 100)); // Preserve 300 and 200.
        vm.roll(1_000);
        proofs.checkpoint(slice(headers, 100, 100)); // Use saved 200 to save 100.

        (uint256 height,) = proofs.tip();
        require(height == 0, "Checkpoint changed tip");
        (uint256[5] memory heights,) = proofs.roots();
        require(heights[4] == 0, "Checkpoint changed roots");

        proofs.recover(slice(headers, 200, 100));
        proofs.recover(slice(headers, 100, 100));
        proofs.recover(slice(headers, 0, 100));

        (height,) = proofs.tip();
        (, bytes32[5] memory roots) = proofs.roots();
        require(height == 300 && roots[4] == referenceRoot(hashes), "Recovery failed");
    }

    function testCheckpointCanConnectExactlyToTip() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 1, GENESIS);
        vm.setBlockhash(1, hashes[0]);
        proofs.checkpoint(headers);
        vm.roll(1_000);
        proofs.recover(headers);
    }

    function testCheckpointRejectsEmpty() public {
        Proofs proofs = deploy(0);
        vm.expectRevert(bytes("Empty update"));
        proofs.checkpoint(new bytes[](0));
    }

    function testCheckpointRejectsUnknownAnchor() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers,) = history(0, 2, GENESIS);
        vm.roll(1_000);
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.checkpoint(slice(headers, 0, 1));
    }

    function testCheckpointRejectsBrokenChainAtomically() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 3, GENESIS);
        vm.setBlockhash(3, hashes[2]);
        bytes[] memory broken = slice(headers, 0, 2);
        broken[1] = header(GENESIS, 2);
        vm.expectRevert(bytes("Header hash mismatch"));
        proofs.checkpoint(broken);

        vm.roll(1_000);
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.checkpoint(slice(headers, 0, 1));
    }

    function testCheckpointRejectsDisconnectedTip() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 1, keccak256("other tip"));
        vm.setBlockhash(1, hashes[0]);
        vm.expectRevert(bytes("Disconnected history"));
        proofs.checkpoint(headers);
    }

    function testNativeAnchorTakesPrecedence() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 2, GENESIS);
        vm.setBlockhash(2, hashes[1]);
        proofs.checkpoint(slice(headers, 0, 1));

        // Defensive precedence check; a real reorg would also revert the cache.
        vm.setBlockhash(2, keccak256("different canonical hash"));
        vm.expectRevert(bytes("Header hash mismatch"));
        proofs.recover(headers);
    }

    function testCheckpointRejectsWrongNumber() public {
        Proofs proofs = deploy(0);
        bytes[] memory headers = new bytes[](2);
        headers[1] = header(GENESIS, 1);
        headers[0] = header(keccak256(headers[1]), 3);
        vm.setBlockhash(3, keccak256(headers[0]));
        vm.expectRevert(bytes("Header number mismatch"));
        proofs.checkpoint(headers);
    }

    function testCheckpointRejectsBelowTip() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 2, GENESIS);
        vm.setBlockhash(2, hashes[1]);
        bytes[] memory tooLong = new bytes[](3);
        tooLong[0] = headers[0];
        vm.expectRevert(bytes("Checkpoint below tip"));
        proofs.checkpoint(tooLong);
    }

    function testReorgRollsBackRecoveryAnchorsAndRoots() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 100, GENESIS);
        uint256 snapshot = vm.snapshotState();
        vm.roll(101);
        vm.setBlockhash(100, hashes[99]);
        proofs.checkpoint(slice(headers, 0, 50));
        proofs.recover(headers);

        // Replacing the anchor's block also replaces all later transactions.
        require(vm.revertToState(snapshot), "Reorg simulation failed");
        (uint256 height,) = proofs.tip();
        (uint256[5] memory heights,) = proofs.roots();
        require(height == 0 && heights[4] == 0, "Reorg retained commitment");

        vm.roll(1_000);
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.recover(slice(headers, 50, 50));
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.checkpoint(slice(headers, 0, 50));
    }

    function testRejectWrongAnchor() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers,) = history(0, 1, GENESIS);
        vm.setBlockhash(1, keccak256("wrong"));
        vm.expectRevert(bytes("Header hash mismatch"));
        proofs.recover(headers);
    }

    function testRejectDisconnectedHistory() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 1, keccak256("other tip"));
        vm.setBlockhash(1, hashes[0]);
        vm.expectRevert(bytes("Disconnected history"));
        proofs.recover(headers);
    }

    function testRejectWrongNumber() public {
        Proofs proofs = deploy(0);
        bytes[] memory headers = new bytes[](1);
        headers[0] = header(GENESIS, 2);
        vm.setBlockhash(1, keccak256(headers[0]));
        vm.expectRevert(bytes("Header number mismatch"));
        proofs.recover(headers);
    }

    function testRejectExpiredAnchor() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers,) = history(0, 1, GENESIS);
        vm.roll(258);
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.recover(headers);
    }

    function testOldestAvailableAnchor() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 1, GENESIS);
        vm.roll(257);
        vm.setBlockhash(1, hashes[0]);
        proofs.recover(headers);
    }

    function testRejectBrokenMiddleAtomically() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 101, GENESIS);
        headers[50] = header(GENESIS, 51);
        vm.setBlockhash(101, hashes[100]);
        vm.expectRevert(bytes("Header hash mismatch"));
        proofs.recover(headers);

        (uint256 height, bytes32 hash) = proofs.tip();
        (uint256[5] memory heights,) = proofs.roots();
        require(height == 0 && hash == GENESIS && heights[4] == 0, "Partial update");
    }

    function testRejectTruncatedHeader() public {
        Proofs proofs = deploy(0);
        bytes[] memory headers = new bytes[](1);
        headers[0] = hex"f90200a0";
        vm.setBlockhash(1, keccak256(headers[0]));
        vm.expectRevert(bytes("Invalid RLP list length"));
        proofs.recover(headers);
    }

    function testRejectUnusedFrontierSlot() public {
        vm.roll(10);
        bytes32[33] memory nodes;
        bytes32[5] memory roots;
        nodes[1] = bytes32(uint256(1));
        vm.expectRevert(bytes("Unused frontier slot"));
        new Proofs(0, GENESIS, nodes, roots);
    }

    function testFullTree() public {
        uint256 height = (1 << 32) - 2;
        Proofs proofs = deploy(height);
        (bytes[] memory headers, bytes32[] memory hashes) = history(height, 1, GENESIS);
        vm.setBlockhash(height + 1, hashes[0]);
        proofs.recover(headers);
        (height,) = proofs.tip();
        require(height == (1 << 32) - 1, "Full tree append failed");

        vm.expectRevert(bytes("Tree full"));
        proofs.recover(headers);
    }

    function testNativeBatches32() public {
        Proofs proofs = deploy(0);
        (, bytes32[] memory hashes) = history(0, 200, GENESIS);
        (uint256 initialHeight, bytes32 initialHash, bytes32[33] memory initialFrontier, bytes32[5] memory initialRoots)
        = proofs.bootstrap();
        bytes32 bootstrapBefore = keccak256(abi.encode(initialHeight, initialHash, initialFrontier, initialRoots));
        vm.roll(201);

        for (uint256 i; i < 200; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        for (uint256 endHeight = 32; endHeight <= 192; endHeight += 32) {
            vm.roll(endHeight + 1);
            proofs.update();
        }

        vm.roll(201);
        proofs.update();
        (uint256 height, bytes32 hash) = proofs.tip();
        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();
        require(height == 200 && hash == hashes[199], "Wrong tip");
        require(heights[4] == 200 && roots[4] == referenceRoot(hashes), "Wrong native root");
        require(heights[3] == 0 && roots[3] == referenceRoot(new bytes32[](0)), "Changed older checkpoint");
        (initialHeight, initialHash, initialFrontier, initialRoots) = proofs.bootstrap();
        require(
            keccak256(abi.encode(initialHeight, initialHash, initialFrontier, initialRoots)) == bootstrapBefore,
            "Bootstrap changed"
        );
    }

    function testNativeMatchesHeaders() public {
        Proofs native = deploy(0);
        Proofs supplied = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 200, GENESIS);
        vm.roll(201);

        for (uint256 i; i < 200; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        native.update();
        supplied.recover(headers);
        (uint256[5] memory nativeHeights, bytes32[5] memory nativeRoots) = native.roots();
        (uint256[5] memory suppliedHeights, bytes32[5] memory suppliedRoots) = supplied.roots();
        require(
            keccak256(abi.encode(nativeHeights, nativeRoots)) == keccak256(abi.encode(suppliedHeights, suppliedRoots)),
            "Native and header roots differ"
        );
    }

    function testNativeMixedWithHeaders() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 100, GENESIS);
        vm.roll(101);

        for (uint256 i; i < 100; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        vm.roll(33);
        proofs.update();
        vm.roll(65);
        proofs.recover(slice(headers, 36, 32));
        vm.roll(101);
        proofs.update();
        (, bytes32[5] memory roots) = proofs.roots();
        require(roots[4] == referenceRoot(hashes), "Mixed update root mismatch");
    }

    function testNativeOldestAvailableBlock() public {
        Proofs proofs = deploy(0);
        (, bytes32[] memory hashes) = history(0, 256, GENESIS);
        vm.roll(257);

        for (uint256 i; i < 256; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        proofs.update();
        (uint256 height, bytes32 hash) = proofs.tip();
        require(height == 256 && hash == hashes[255], "Oldest native block rejected");
    }

    function testNativeRejectExpiredOldestBlock() public {
        Proofs proofs = deploy(0);
        vm.roll(258);
        vm.setBlockhash(32, keccak256("available endpoint"));
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.update();
        (uint256 height,) = proofs.tip();
        require(height == 0, "Expired batch changed tip");
    }

    function testNativeMissingHashIsAtomic() public {
        Proofs proofs = deploy(0);
        (, bytes32[] memory hashes) = history(0, 100, GENESIS);
        vm.roll(101);

        for (uint256 i; i < 100; ++i) {
            if (i != 49) {
                vm.setBlockhash(i + 1, hashes[i]);
            }
        }

        vm.setBlockhash(50, bytes32(0));
        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.update();
        (uint256 height, bytes32 hash) = proofs.tip();
        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();
        require(height == 0 && hash == GENESIS && heights[4] == 0, "Partial native update");
        require(roots[4] == referenceRoot(new bytes32[](0)), "Changed root after failure");

        vm.setBlockhash(50, hashes[49]);
        proofs.update();
        (, roots) = proofs.roots();
        require(roots[4] == referenceRoot(hashes), "Native retry failed");
    }

    function testNativeStopsAtPreviousBlock() public {
        Proofs proofs = deploy(0);
        (, bytes32[] memory hashes) = history(0, 32, GENESIS);
        vm.roll(33);

        for (uint256 i; i < 32; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        proofs.update();
        (uint256 height, bytes32 hash) = proofs.tip();
        require(height == block.number - 1 && hash == hashes[31], "Did not stop at previous block");
        vm.expectRevert(bytes("Empty update"));
        proofs.update();
    }

    function testNativeRejectEmptyUpdate() public {
        Proofs proofs = deploy(1);
        vm.roll(2);
        vm.expectRevert(bytes("Empty update"));
        proofs.update();
    }

    function testNativeCrossEveryInterval() public {
        Proofs proofs = deploy(999_999);
        (bytes[] memory headers, bytes32[] memory hashes) = history(999_999, 1, GENESIS);
        vm.roll(1_000_001);
        vm.setBlockhash(1_000_000, hashes[0]);
        proofs.update();
        (uint256[5] memory heights, bytes32[5] memory roots) = proofs.roots();

        for (uint256 i; i < 5; ++i) {
            require(heights[i] == 1_000_000 && roots[i] == roots[0], "Native checkpoint not captured");
        }

        Proofs supplied = deploy(999_999);
        supplied.recover(headers);
        (, bytes32[5] memory suppliedRoots) = supplied.roots();
        require(roots[0] == suppliedRoots[0], "Native boundary root mismatch");
    }

    function testNativeFullTree() public {
        uint256 height = (1 << 32) - 2;
        Proofs proofs = deploy(height);
        (, bytes32[] memory hashes) = history(height, 1, GENESIS);
        vm.roll(height + 2);
        vm.setBlockhash(height + 1, hashes[0]);
        proofs.update();
        (height,) = proofs.tip();
        require(height == (1 << 32) - 1, "Native full tree append failed");
        vm.roll((1 << 32) + 1);
        vm.expectRevert(bytes("Tree full"));
        proofs.update();
    }

    function testNativeResumeAfterHeaderRecovery() public {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, 300, GENESIS);
        vm.roll(301);

        for (uint256 i = 99; i < 300; ++i) {
            vm.setBlockhash(i + 1, hashes[i]);
        }

        vm.expectRevert(bytes("Anchor unavailable"));
        proofs.update();
        proofs.recover(slice(headers, 200, 100));
        proofs.update();
        (, bytes32[5] memory roots) = proofs.roots();
        require(roots[4] == referenceRoot(hashes), "Native resume root mismatch");
    }

    function testGasNative32() public {
        Proofs proofs = deploy(0);
        vm.roll(33);

        for (uint256 i = 1; i <= 32; ++i) {
            vm.setBlockhash(i, keccak256(abi.encode(i)));
        }

        uint256 before = gasleft();
        proofs.update();
        emit log_named_uint("native append execution gas (excludes transaction calldata)", before - gasleft());
    }

    function testGas50() public {
        benchmark(50);
    }

    function testGas100() public {
        benchmark(100);
    }

    function testGas250() public {
        benchmark(250);
    }

    function benchmark(uint256 count) private {
        Proofs proofs = deploy(0);
        (bytes[] memory headers, bytes32[] memory hashes) = history(0, count, GENESIS);
        vm.setBlockhash(count, hashes[count - 1]);
        uint256 before = gasleft();
        proofs.recover(headers);
        emit log_named_uint("append execution gas (excludes transaction calldata)", before - gasleft());
    }

    function deploy(uint256 height) private returns (Proofs) {
        vm.roll(height + 257);
        bytes32[33] memory nodes;
        bytes32[5] memory roots;
        uint256 count = height + 1;

        for (uint256 level; level <= 32; ++level) {
            if ((count >> level) & 1 != 0) {
                nodes[level] = keccak256(abi.encode(level));
            }
        }

        if (height == 0) {
            nodes[0] = keccak256(abi.encodePacked(bytes1(0), block.chainid, uint256(0), GENESIS));
        }

        for (uint256 i; i < 5; ++i) {
            roots[i] = height == 0 ? referenceRoot(new bytes32[](0)) : keccak256("trusted bootstrap root");
        }

        return new Proofs(height, GENESIS, nodes, roots);
    }

    function history(uint256 height, uint256 count, bytes32 parent)
        private
        pure
        returns (bytes[] memory headers, bytes32[] memory hashes)
    {
        headers = new bytes[](count);
        hashes = new bytes32[](count);

        for (uint256 i; i < count; ++i) {
            bytes memory encoded = header(parent, height + i + 1);
            parent = keccak256(encoded);
            headers[count - i - 1] = encoded;
            hashes[i] = parent;
        }
    }

    function slice(bytes[] memory headers, uint256 start, uint256 count) private pure returns (bytes[] memory part) {
        part = new bytes[](count);

        for (uint256 i; i < count; ++i) {
            part[i] = headers[start + i];
        }
    }

    // Synthetic RLP with the correct parent/number positions and a large
    // nonzero trailing field. Authentication is mocked, not consensus.
    function header(bytes32 parent, uint256 number) private pure returns (bytes memory) {
        bytes memory integer;

        if (number < 128) {
            integer = abi.encodePacked(uint8(number));
        } else {
            uint256 size;
            uint256 value = number;

            while (value != 0) {
                ++size;
                value >>= 8;
            }

            integer = new bytes(size + 1);
            integer[0] = bytes1(uint8(0x80 + size));

            for (uint256 i; i < size; ++i) {
                integer[size - i] = bytes1(uint8(number >> (8 * i)));
            }
        }

        bytes memory padding = new bytes(512);

        for (uint256 i; i < padding.length; ++i) {
            padding[i] = 0x11;
        }

        bytes memory payload = abi.encodePacked(hex"a0", parent, hex"80808080808080", integer, hex"b90200", padding);
        return abi.encodePacked(hex"f9", uint16(payload.length), payload);
    }

    // Independent, explicit padded tree, rather than the contract's frontier.
    function referenceRoot(bytes32[] memory hashes) private view returns (bytes32) {
        bytes32[] memory nodes = new bytes32[](hashes.length + 1);
        nodes[0] = keccak256(abi.encodePacked(bytes1(0), block.chainid, uint256(0), GENESIS));

        for (uint256 i; i < hashes.length; ++i) {
            nodes[i + 1] = keccak256(abi.encodePacked(bytes1(0), block.chainid, i + 1, hashes[i]));
        }

        bytes32 empty;
        uint256 count = nodes.length;

        for (uint256 level; level < 32; ++level) {
            for (uint256 i; i < count; i += 2) {
                bytes32 right = i + 1 < count ? nodes[i + 1] : empty;
                nodes[i / 2] = keccak256(abi.encodePacked(bytes1(0x01), nodes[i], right));
            }

            count = (count + 1) / 2;
            empty = keccak256(abi.encodePacked(bytes1(0x01), empty, empty));
        }

        return nodes[0];
    }
}
