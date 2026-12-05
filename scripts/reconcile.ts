import mongoose from "mongoose";

import { dbConnect, dbDisconnect } from "../src/server/db/mongoose";
import { findLedgerDrift, findStockDrift } from "../src/server/modules/platform/reconcile.service";
import { logger } from "../src/server/shared/logger";

/**
 * Reconciliation CLI.
 *
 * Asserts that the caches this project keeps agree with the append-only
 * ledgers behind them:
 *
 *   1. product.stockMilli == Σ stockMovements.qtyMilli
 *   2. each party's last balanceAfterPaisa == Σ ledgerEntries.amountPaisa
 *
 * Exits non-zero on drift so CI, and an operator on a real database, fail
 * loudly rather than serving numbers that disagree with the audit trail. The
 * checks themselves live in `reconcile.service` so the test suite exercises
 * the exact code that guards production.
 */

async function main(): Promise<void> {
  await dbConnect();
  logger.info("reconcile.start", { database: mongoose.connection.name });

  const stockDrift = await findStockDrift();
  const ledgerDrift = await findLedgerDrift();

  for (const row of stockDrift) {
    logger.error("reconcile.stock_drift", { ...row });
  }
  for (const row of ledgerDrift) {
    logger.error("reconcile.ledger_drift", { ...row });
  }

  await dbDisconnect();

  if (stockDrift.length > 0 || ledgerDrift.length > 0) {
    logger.error("reconcile.failed", {
      stockDrift: stockDrift.length,
      ledgerDrift: ledgerDrift.length,
    });
    process.exitCode = 1;
    return;
  }

  logger.info("reconcile.done", { clean: true });
}

void main();
