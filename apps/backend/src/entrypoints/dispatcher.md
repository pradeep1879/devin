# complete flow of redis + Bullmq

startDispatcher()
 │
 ├─ prisma.$connect()                  → Connect to PostgreSQL
 ├─ createQueueRedisConnection()       → Connect to Redis
 ├─ createAgentExecutionQueue()       → Set up the "agent-execution" BullMQ queue
 ├─ queue.waitUntilReady()            → Wait for the queue to be ready
 ├─ new AbortController()             → Create a signal for stopping the loop
 │
 └─ runOutboxDispatcher()              → Keep checking for work
      │
      └─ dispatchOutboxBatch()         → Handle one batch
           │
           ├─ claimOutboxBatch()       → Reserve events A, B, C in PostgreSQL
           │
           ├─ dispatchOutboxEvent(A)
           │    └─ enqueueAgentExecution(executionId A)
           │         └─ queue.add("execute", ...) → Job A in Redis
           │
           ├─ dispatchOutboxEvent(B)
           │    └─ enqueueAgentExecution(executionId B)
           │         └─ queue.add("execute", ...) → Job B in Redis
           │
           └─ dispatchOutboxEvent(C)
                └─ enqueueAgentExecution(executionId C)
                     └─ queue.add("execute", ...) → Job C in Redis