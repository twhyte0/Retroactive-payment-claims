import { describe, expect, it } from "vitest";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const claimant1 = accounts.get("wallet_1")!;
const claimant2 = accounts.get("wallet_2")!;
const arbitrator = accounts.get("wallet_3")!;

describe("Retroactive Payment Claims Contract", () => {
  
  it("funds the contract", () => {
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("creates a claim period", () => {
    // Fund first
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Q1 2024 Contributors"),
        Cl.stringAscii("Retroactive payment for early contributors"),
        Cl.uint(5000000),
        Cl.uint(1000) // Duration in blocks
      ],
      deployer
    );
    expect(result).toBeOk(Cl.uint(1));
  });

  it("adds eligible claimant", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    // Add claimant
    const proofHash = new Uint8Array(32).fill(1);
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100), // Contribution score
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("retrieves eligible claim info", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Check eligibility
    const claimInfo = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-eligible-claim",
      [Cl.uint(1), Cl.principal(claimant1)],
      deployer
    );
    
    expect(claimInfo.result).toBeSome(
      Cl.tuple({
        "allocated-amount": Cl.uint(1000000),
        "claimed-amount": Cl.uint(0),
        "contribution-score": Cl.uint(100),
        "proof-hash": Cl.bufferFromUint8Array(proofHash),
        "is-verified": Cl.bool(true)
      })
    );
  });

  it("allows claimant to claim full amount", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Claim
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "claim-full-amount",
      [Cl.uint(1)],
      claimant1
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("allows partial claims", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Claim 50%
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "claim-partial",
      [Cl.uint(1), Cl.uint(50)],
      claimant1
    );
    expect(result).toBeOk(Cl.bool(true));

    // Check remaining claimable
    const remaining = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-claimable-amount",
      [Cl.uint(1), Cl.principal(claimant1)],
      deployer
    );
    expect(remaining.result).toBeUint(500000);
  });

  it("tracks claim history", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Make claim
    simnet.callPublicFn(
      "retroactive-claims",
      "claim-payment",
      [Cl.uint(1), Cl.uint(500000)],
      claimant1
    );

    // Check history
    const history = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-claim-history",
      [Cl.uint(1), Cl.principal(claimant1), Cl.uint(1)],
      deployer
    );
    
    expect(history.result).toBeSome(
      Cl.tuple({
        amount: Cl.uint(500000),
        timestamp: Cl.uint(0),
        "claim-type": Cl.stringAscii("standard")
      })
    );
  });

  it("prevents over-claiming", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(500000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Try to claim more than allocated
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "claim-payment",
      [Cl.uint(1), Cl.uint(600000)],
      claimant1
    );
    expect(result).toBeErr(Cl.uint(103)); // err-insufficient-balance
  });

  it("adds and verifies arbitrator", () => {
    // Add arbitrator
    const addResult = simnet.callPublicFn(
      "retroactive-claims",
      "add-arbitrator",
      [Cl.principal(arbitrator)],
      deployer
    );
    expect(addResult.result).toBeOk(Cl.bool(true));

    // Check arbitrator status
    const isArb = simnet.callReadOnlyFn(
      "retroactive-claims",
      "is-arbitrator",
      [Cl.principal(arbitrator)],
      deployer
    );
    expect(isArb.result).toBeBool(true);
  });

  it("arbitrator can add claimants", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "add-arbitrator",
      [Cl.principal(arbitrator)],
      deployer
    );

    // Arbitrator adds claimant
    const proofHash = new Uint8Array(32).fill(2);
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant2),
        Cl.uint(750000),
        Cl.uint(75),
        Cl.bufferFromUint8Array(proofHash)
      ],
      arbitrator
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("retrieves remaining pool amount", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    const proofHash = new Uint8Array(32).fill(1);
    simnet.callPublicFn(
      "retroactive-claims",
      "add-eligible-claimant",
      [
        Cl.uint(1),
        Cl.principal(claimant1),
        Cl.uint(1000000),
        Cl.uint(100),
        Cl.bufferFromUint8Array(proofHash)
      ],
      deployer
    );

    // Claim some
    simnet.callPublicFn(
      "retroactive-claims",
      "claim-payment",
      [Cl.uint(1), Cl.uint(300000)],
      claimant1
    );

    // Check remaining pool
    const remaining = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-remaining-pool",
      [Cl.uint(1)],
      deployer
    );
    expect(remaining.result).toBeUint(4700000);
  });

  it("closes claim period", () => {
    // Setup
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    simnet.callPublicFn(
      "retroactive-claims",
      "create-claim-period",
      [
        Cl.stringAscii("Period 1"),
        Cl.stringAscii("Test period"),
        Cl.uint(5000000),
        Cl.uint(1000)
      ],
      deployer
    );

    // Close period
    const { result } = simnet.callPublicFn(
      "retroactive-claims",
      "close-claim-period",
      [Cl.uint(1)],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));

    // Check period is inactive
    const period = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-claim-period",
      [Cl.uint(1)],
      deployer
    );
    expect(period.result).toBeSome(
      Cl.tuple({
        name: Cl.stringAscii("Period 1"),
        description: Cl.stringAscii("Test period"),
        "total-pool": Cl.uint(5000000),
        "claimed-amount": Cl.uint(0),
        "start-time": Cl.uint(0),
        "end-time": Cl.uint(1000),
        "is-active": Cl.bool(false),
        "created-at": Cl.uint(0)
      })
    );
  });

  it("retrieves total stats", () => {
    simnet.callPublicFn(
      "retroactive-claims",
      "fund-contract",
      [Cl.uint(10000000)],
      deployer
    );

    const stats = simnet.callReadOnlyFn(
      "retroactive-claims",
      "get-total-stats",
      [],
      deployer
    );
    
    expect(stats.result).toBeTuple({
      "total-periods": Cl.uint(0),
      "total-paid": Cl.uint(0),
      "total-eligible": Cl.uint(0),
      "contract-balance": Cl.uint(10000000)
    });
  });
});