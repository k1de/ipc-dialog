import { IPCResponder } from '../dist/index.js';

const responder = new IPCResponder(process, { pingIntervalMs: 1000 });

// Echo handler - instant response
responder.onRequest('echo', (message) => {
    return {
        type: 'echo-response',
        value: message.value
    };
});

// Instant handler - no delay
responder.onRequest('instant', (message) => {
    return {
        type: 'instant-response',
        value: message.value
    };
});

// Slow handler - simulates long-running task with ping
responder.onRequest('slow', async (message) => {
    await new Promise(resolve => setTimeout(resolve, message.delay || 3000));
    return {
        type: 'slow-response',
        completed: true
    };
});

// Fire-and-forget message handler
responder.onMessage('notify', (message) => {
    console.log('  Worker received notification:', message.status);
});

// Worker-to-parent request handler
responder.onRequest('requestFromParent', async (message) => {
    const { IPCWrapper } = await import('../dist/index.js');
    const parent = new IPCWrapper(process);

    // Send request to parent
    const parentData = await parent.request('getDataFromParent', { workerId: message.workerId }, { adaptiveTimeoutMs: 3000 });

    return {
        type: 'worker-received-parent-data',
        parentData: parentData.data
    };
});

console.log('Worker ready');
