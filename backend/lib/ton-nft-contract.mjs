import { Address, beginCell, Cell, contractAddress, storeStateInit, toNano } from "@ton/core";

// TON reference NFT collection/item code from the official TON minting guide.
// The backend never signs with an owner seed; it only prepares StateInit for TonConnect.
const NFT_COLLECTION_CODE_BOC = "te6cckECFAEAAh8AART/APSkE/S88sgLAQIBYgkCAgEgBAMAJbyC32omh9IGmf6mpqGC3oahgsQCASAIBQIBIAcGAC209H2omh9IGmf6mpqGAovgngCOAD4AsAAvtdr9qJofSBpn+pqahg2IOhph+mH/SAYQAEO4tdMe1E0PpA0z/U1NQwECRfBNDUMdQw0HHIywcBzxbMyYAgLNDwoCASAMCwA9Ra8ARwIfAFd4AYyMsFWM8WUAT6AhPLaxLMzMlx+wCAIBIA4NABs+QB0yMsCEsoHy//J0IAAtAHIyz/4KM8WyXAgyMsBE/QA9ADLAMmAE59EGOASK3wAOhpgYC42Eit8H0gGADpj+mf9qJofSBpn+pqahhBCDSenKgpQF1HFBuvgoDoQQhUZYBWuEAIZGWCqALnixJ9AQpltQnlj+WfgOeLZMAgfYBwGyi544L5cMiS4ADxgRLgAXGBEuAB8YEYGYHgAkExIREAA8jhXU1DAQNEEwyFAFzxYTyz/MzMzJ7VTgXwSED/LwACwyNAH6QDBBRMhQBc8WE8s/zMzMye1UAKY1cAPUMI43gED0lm+lII4pBqQggQD6vpPywY/egQGTIaBTJbvy9AL6ANQwIlRLMPAGI7qTAqQC3gSSbCHis+YwMlBEQxPIUAXPFhPLP8zMzMntVABgNQLTP1MTu/LhklMTugH6ANQwKBA0WfAGjhIBpENDyFAFzxYTyz/MzMzJ7VSSXwXiN0CayQ==";
const NFT_ITEM_CODE_BOC = "te6cckECDQEAAdAAART/APSkE/S88sgLAQIBYgMCAAmhH5/gBQICzgcEAgEgBgUAHQDyMs/WM8WAc8WzMntVIAA7O1E0NM/+kAg10nCAJp/AfpA1DAQJBAj4DBwWW1tgAgEgCQgAET6RDBwuvLhTYALXDIhxwCSXwPg0NMDAXGwkl8D4PpA+kAx+gAxcdch+gAx+gAw8AIEs44UMGwiNFIyxwXy4ZUB+kDUMBAj8APgBtMf0z+CEF/MPRRSMLqOhzIQN14yQBPgMDQ0NTWCEC/LJqISuuMCXwSED/LwgCwoAcnCCEIt3FzUFyMv/UATPFhAkgEBwgBDIywVQB88WUAX6AhXLahLLH8s/Im6zlFjPFwGRMuIByQH7AAH2UTXHBfLhkfpAIfAB+kDSADH6AIIK+vCAG6EhlFMVoKHeItcLAcMAIJIGoZE24iDC//LhkiGOPoIQBRONkchQCc8WUAvPFnEkSRRURqBwgBDIywVQB88WUAX6AhXLahLLH8s/Im6zlFjPFwGRMuIByQH7ABBHlBAqN1viDACCAo41JvABghDVMnbbEDdEAG1xcIAQyMsFUAfPFlAF+gIVy2oSyx/LPyJus5RYzxcBkTLiAckB+wCTMDI04lUC8ANqhGIu";

function bufferToChunks(buffer, chunkSize) {
  const chunks = [];
  let cursor = Buffer.from(buffer);

  while (cursor.byteLength > 0) {
    chunks.push(cursor.subarray(0, chunkSize));
    cursor = cursor.subarray(chunkSize);
  }

  return chunks;
}

export function makeSnakeCell(data) {
  const chunks = bufferToChunks(Buffer.isBuffer(data) ? data : Buffer.from(String(data)), 127);

  if (chunks.length === 0) {
    return beginCell().endCell();
  }

  if (chunks.length === 1) {
    return beginCell().storeBuffer(chunks[0]).endCell();
  }

  let current = beginCell();

  for (let index = chunks.length - 1; index >= 0; index -= 1) {
    current.storeBuffer(chunks[index]);

    if (index - 1 >= 0) {
      const next = beginCell();
      next.storeRef(current);
      current = next;
    }
  }

  return current.endCell();
}

export function encodeOffChainContent(uri) {
  return makeSnakeCell(Buffer.concat([Buffer.from([0x01]), Buffer.from(String(uri))]));
}

function normalizeRoyaltyPercent(value) {
  const numeric = Number(value);

  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }

  return numeric > 1 ? numeric / 100 : numeric;
}

export function buildNftCollectionStateInit(input) {
  const ownerAddress = Address.parse(input.ownerAddress);
  const royaltyAddress = Address.parse(input.royaltyAddress || input.ownerAddress);
  const collectionCode = Cell.fromBase64(NFT_COLLECTION_CODE_BOC);
  const itemCode = Cell.fromBase64(NFT_ITEM_CODE_BOC);
  const dataCell = beginCell();
  dataCell.storeAddress(ownerAddress);
  dataCell.storeUint(Math.max(0, Number(input.nextItemIndex) || 0), 64);

  const contentCell = beginCell();
  contentCell.storeRef(encodeOffChainContent(input.collectionContentUrl));
  contentCell.storeRef(beginCell().storeBuffer(Buffer.from(String(input.commonContentUrl))).endCell());
  dataCell.storeRef(contentCell.endCell());
  dataCell.storeRef(itemCode);

  const royaltyBase = 1000;
  const royaltyFactor = Math.max(0, Math.min(royaltyBase, Math.floor(normalizeRoyaltyPercent(input.royaltyPercent) * royaltyBase)));
  const royaltyCell = beginCell()
    .storeUint(royaltyFactor, 16)
    .storeUint(royaltyBase, 16)
    .storeAddress(royaltyAddress)
    .endCell();
  dataCell.storeRef(royaltyCell);

  return {
    code: collectionCode,
    data: dataCell.endCell(),
  };
}

export function buildNftCollectionDeploy(input) {
  const stateInit = buildNftCollectionStateInit(input);
  const address = contractAddress(0, stateInit);
  const network = input.network === "testnet" ? "testnet" : "mainnet";
  const friendlyAddress = address.toString({
    bounceable: false,
    testOnly: network === "testnet",
    urlSafe: true,
  });
  const stateInitCell = beginCell().store(storeStateInit(stateInit)).endCell();
  const stateInitBase64 = stateInitCell.toBoc().toString("base64");

  return {
    address,
    friendlyAddress,
    stateInit,
    stateInitBase64,
    stateInitHash: stateInitCell.hash().toString("hex"),
    codeHash: stateInit.code.hash().toString("hex"),
    transaction: {
      validUntil: Math.floor((Date.now() + 5 * 60 * 1000) / 1000),
      messages: [
        {
          address: friendlyAddress,
          amount: toNano(String(input.deployAmountTon || "0.05")).toString(),
          stateInit: stateInitBase64,
        },
      ],
    },
  };
}

export function buildNftItemMintTransaction(input) {
  const collectionAddress = Address.parse(input.collectionAddress);
  const recipientAddress = Address.parse(input.recipientAddress);
  const itemIndex = Math.max(0, Number(input.itemIndex) || 0);
  const queryId = BigInt(input.queryId ?? Date.now());
  const itemBalanceTon = String(input.itemBalanceTon || "0.05");
  const messageAmountTon = String(input.messageAmountTon || "0.06");
  const itemContentPath = String(input.itemContentPath || `${itemIndex}.json`);
  const network = input.network === "testnet" ? "testnet" : "mainnet";
  const itemContent = beginCell()
    .storeAddress(recipientAddress)
    .storeRef(beginCell().storeBuffer(Buffer.from(itemContentPath)).endCell())
    .endCell();
  const body = beginCell()
    .storeUint(1, 32)
    .storeUint(queryId, 64)
    .storeUint(itemIndex, 64)
    .storeCoins(toNano(itemBalanceTon))
    .storeRef(itemContent)
    .endCell();

  return {
    itemIndex,
    queryId: queryId.toString(),
    itemContentPath,
    transaction: {
      validUntil: Math.floor((Date.now() + 5 * 60 * 1000) / 1000),
      messages: [
        {
          address: collectionAddress.toString({
            bounceable: true,
            testOnly: network === "testnet",
            urlSafe: true,
          }),
          amount: toNano(messageAmountTon).toString(),
          payload: body.toBoc().toString("base64"),
        },
      ],
    },
  };
}
