import { IPCResponder } from '../dist/index.js';

const responder = new IPCResponder(process, { pingIntervalMs: 1000 });

// Echo handler - instant response
responder.onRequest('echo', (data) => {
    return {
        type: 'echo-response',
        value: data.value
    };
});

// Instant handler - no delay
responder.onRequest('instant', (data) => {
    return {
        type: 'instant-response',
        value: data.value
    };
});

// Slow handler - simulates long-running task with ping
responder.onRequest('slow', async (data) => {
    await new Promise(resolve => setTimeout(resolve, data.delay || 3000));
    return {
        type: 'slow-response',
        completed: true
    };
});

// Fire-and-forget message handler
responder.onMessage('notify', (data) => {
    console.log('  Worker received notification:', data.status);
});

// Worker-to-parent request handler
responder.onRequest('requestFromParent', async (data) => {
    const { IPCWrapper } = await import('../dist/index.js');
    const parent = new IPCWrapper(process);

    // Send request to parent
    const parentData = await parent.request('getDataFromParent', { workerId: data.workerId }, { adaptiveTimeoutMs: 3000 });

    return {
        type: 'worker-received-parent-data',
        parentData: parentData
    };
});

console.log('Worker ready');
