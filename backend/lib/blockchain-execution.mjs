function createExecutionError(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeMintLedger(collection) {
  const ledger = collection?.options?.mintLedger;

  if (!ledger || typeof ledger !== "object" || Array.isArray(ledger)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(ledger)
      .map(([wallet, minted]) => [String(wallet).trim(), Math.max(0, Number(minted) || 0)])
      .filter(([wallet]) => Boolean(wallet)),
  );
}

export class SimulationBlockchainExecutionService {
  constructor({ prisma }) {
    this.prisma = prisma;
  }

  async deployCollection(collectionId) {
    return {
      collectionId: String(collectionId),
      executionMode: "simulation",
      status: "simulated",
      transactionHash: null,
    };
  }

  async mint(collectionId, userWallet, quantity) {
    return {
      collectionId: String(collectionId),
      executionMode: "simulation",
      wallet: String(userWallet ?? "").trim() || null,
      quantity: Math.max(1, Number(quantity) || 1),
      transactionHash: null,
    };
  }

  async getOwner() {
    return null;
  }

  async verifyOwnership(collectionId, _itemId, wallet) {
    const walletKey = String(wallet ?? "").trim();

    if (!walletKey) {
      return false;
    }

    const collection = await this.prisma.collection.findUnique({
      where: { id: String(collectionId) },
      select: {
        options: true,
      },
    });

    if (!collection) {
      throw createExecutionError("Collection not found", 404);
    }

    const mintLedger = normalizeMintLedger(collection);
    return Math.max(0, Number(mintLedger[walletKey]) || 0) > 0;
  }
}

export class TonBlockchainExecutionService {
  async deployCollection() {
    throw createExecutionError("TON execution service is not connected yet", 501);
  }

  async mint() {
    throw createExecutionError("TON execution service is not connected yet", 501);
  }

  async getOwner() {
    throw createExecutionError("TON execution service is not connected yet", 501);
  }

  constructor({ prisma }) {
    this.prisma = prisma;
  }

  async verifyOwnership(collectionId, _itemId, wallet) {
    const walletKey = String(wallet ?? "").trim();

    if (!walletKey) {
      return false;
    }

    const collection = await this.prisma.collection.findUnique({
      where: { id: String(collectionId) },
      select: {
        options: true,
      },
    });

    if (!collection) {
      throw createExecutionError("Collection not found", 404);
    }

    // Until the NFT contract minter is connected, on-chain collections verify
    // ownership against the confirmed TON payment ledger written after
    // TonConnect transaction submission.
    const mintLedger = normalizeMintLedger(collection);
    return Math.max(0, Number(mintLedger[walletKey]) || 0) > 0;
  }
}

export function createBlockchainExecutionService({ executionMode = "simulation", prisma }) {
  return executionMode === "on_chain"
    ? new TonBlockchainExecutionService({ prisma })
    : new SimulationBlockchainExecutionService({ prisma });
}
