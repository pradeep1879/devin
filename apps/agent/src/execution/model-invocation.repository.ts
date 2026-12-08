import { prisma, type Prisma } from "@repo/db";
import { renewExecutionLeaseSchema } from "@repo/db/execution-contracts";

import { lockActiveExecution } from "./active-execution.repository.ts";
import type { ExecutionLease } from "./execution.service.ts";

export function saveModelInvocation(
  lease: ExecutionLease,
  invocation: Omit<Prisma.ModelInvocationCreateManyInput, "executionId">,
) {
  return prisma.$transaction(async (tx) => {
    await lockActiveExecution(tx, renewExecutionLeaseSchema.parse(lease));
    await tx.modelInvocation.createMany({
      data: { ...invocation, executionId: lease.executionId },
      skipDuplicates: true,
    });
  });
}
