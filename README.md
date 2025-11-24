# IPC Request System

Lightweight IPC library for Node.js with bidirectional request-response pattern and optional timeout management.

## Features

-   Bidirectional request-response (parent ↔ worker)
-   Optional adaptive timeout with ping extension
-   Fire-and-forget messaging
-   TypeScript support

## Installation

```bash
npm install ipc-dialog
```

## Quick Start

**Parent:**

```typescript
import { fork } from 'child_process';
import { IPCWrapper } from 'ipc-dialog';

const worker = new IPCWrapper(fork('./worker.js'));
const result = await worker.request('task', { value: 42 });
console.log(result); // { result: 84 }
```

**Worker:**

```typescript
import { IPCResponder } from 'ipc-dialog';

const responder = new IPCResponder();
responder.onRequest('task', async (msg) => {
    return { result: msg.value * 2 };
});
```

**Worker → Parent:**

```typescript
import { IPCWrapper } from 'ipc-dialog';

const parent = new IPCWrapper(process);
const data = await parent.request('getData', { id: 123 });
```

## API

### `IPCWrapper`

```typescript
new IPCWrapper(process: IPCProcess, options?: {
    id?: string;                        // default: 'NOID'
    adaptiveTimeoutMs?: number | null;  // null/Infinity = infinite
    hardTimeoutMs?: number | null;      // null/Infinity = infinite
})

request<T>(type, data?, options?): Promise<T>
send(message)
message(type, data?)
process: T  // Full access to ChildProcess/Worker methods
id: string  // Always set (default: 'NOID')
```

### `IPCResponder`

```typescript
new IPCResponder(options?: {
    pingIntervalMs?: number | null;  // null/0 = disable
})

onRequest(type, handler)
onMessage(type, handler)
offRequest(type)
offMessage(type)
```

### Types

```typescript
import type { IPCMessage, IPCProcess, IPCWrapperOptions, IPCResponderOptions } from 'ipc-dialog';
```

## License

ISC © tish
