/**
 * Web Worker for the Table Builder's table build: runs one table cell (or the table's K3 record) per
 * request, with the same `runTask`/`k3Record` scripts/buildTable.ts's worker processes run. The
 * pool and scheduling live in lib/tableBuilder/tableBuild.ts.
 */
import { maxedContext } from '@/buildTable/maxedAccount';
import { availabilityKey, withTableAvailability, type TableAvailability } from '@/buildTable/availability';
import { k3Record, runTask } from '@/buildTable/task';
import { deliveryStonesKey, type DeliveryStones } from '@/buildTable/stones';
import type { SimulationContext } from '@/auto/types';
import type { TableBuilderWorkerRequest, TableBuilderWorkerResponse } from './tableBuilder.protocol';

// `Worker`, not `DedicatedWorkerGlobalScope`: see researchCalc.worker.ts (dom and webworker libs clash).
const ctx = self as unknown as Worker;

// A build sends one delivery set (and silo mode) many times: build its context once.
let cached: { key: string; context: SimulationContext } | null = null;
function contextFor(
  deliveryIds: string[],
  deferForEarnings: boolean,
  availability?: TableAvailability,
  deliveryStones?: DeliveryStones
): SimulationContext {
  const key = `${deliveryIds.join(',')}|${deferForEarnings}|${availabilityKey(availability)}|${deliveryStonesKey(deliveryStones)}`;
  if (cached?.key !== key)
    cached = {
      key,
      context: withTableAvailability(maxedContext(deliveryIds, deferForEarnings, deliveryStones), availability),
    };
  return cached.context;
}

function post(message: TableBuilderWorkerResponse): void {
  ctx.postMessage(message);
}

ctx.onmessage = (event: MessageEvent<TableBuilderWorkerRequest>) => {
  const msg = event.data;
  try {
    const context = contextFor(msg.deliveryIds, msg.deferForEarnings, msg.availability, msg.deliveryStones);
    if (msg.kind === 'cell') post({ type: 'cell', requestId: msg.requestId, result: runTask(msg.task, context) });
    else post({ type: 'k3', requestId: msg.requestId, result: k3Record(context) });
  } catch (err) {
    post({ type: 'error', requestId: msg.requestId, message: err instanceof Error ? err.message : String(err) });
  }
};
