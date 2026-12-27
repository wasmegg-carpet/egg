/**
 * Messages between the Table Builder's table build (lib/tableBuilder/tableBuild.ts) and its Web
 * Workers (tableBuilder.worker.ts). Every request carries the delivery set, not a context: the
 * worker builds the context itself, so nothing reactive or Pinia-bound crosses the boundary.
 */
import type { K3Record, Task, TaskResult } from '@/buildTable/task';
import type { TableAvailability } from '@/buildTable/availability';
import type { DeliveryStones } from '@/buildTable/stones';

export type TableBuilderWorkerRequest =
  | {
      kind: 'cell';
      requestId: number;
      deliveryIds: string[];
      deferForEarnings: boolean;
      availability?: TableAvailability;
      /** Tachyon and quantum stones other than perfect (buildTable/stones.ts). */
      deliveryStones?: DeliveryStones;
      task: Task;
    }
  | {
      kind: 'k3';
      requestId: number;
      deliveryIds: string[];
      deferForEarnings: boolean;
      availability?: TableAvailability;
      deliveryStones?: DeliveryStones;
    };

export type TableBuilderWorkerResponse =
  | { type: 'cell'; requestId: number; result: TaskResult }
  | { type: 'k3'; requestId: number; result: K3Record }
  | { type: 'error'; requestId: number; message: string };
