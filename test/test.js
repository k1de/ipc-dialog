import { fork } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function runTests() {
    console.log('🧪 Starting IPC tests...\n');

    try {
        await testBasicRequest();
        await testAdaptiveTimeout();
        await testTimeoutError();
        await testFireAndForget();
        await testInfiniteWait();
        await testDefaultTimeouts();
        await testWorkerToParent();

        console.log('\n✅ All tests passed!');
        process.exit(0);
    } catch (error) {
        console.error('\n❌ Test failed:', error);
        process.exit(1);
    }
}

async function testBasicRequest() {
    console.log('Test 1: Basic request-response');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker' });

    const result = await wrapper.request('echo', { value: 'Hello' });

    if (result.type !== 'echo-response' || result.value !== 'Hello') {
        throw new Error('Echo test failed');
    }

    wrapper.process.kill();
    console.log('  ✓ Basic request-response works\n');
}

async function testAdaptiveTimeout() {
    console.log('Test 2: Request with adaptive timeout');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker' });

    const startTime = Date.now();
    const result = await wrapper.request('slow', { delay: 2000 }, { adaptiveTimeoutMs: 5000 });
    const elapsed = Date.now() - startTime;

    if (result.type !== 'slow-response' || elapsed < 2000) {
        throw new Error('Slow task test failed');
    }

    wrapper.process.kill();
    console.log('  ✓ Adaptive timeout works with ping\n');
}

async function testTimeoutError() {
    console.log('Test 3: Adaptive timeout error');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker' });

    try {
        // Request slow task (3 seconds) with short timeout (1 second)
        await wrapper.request('slow', { delay: 3000 }, { adaptiveTimeoutMs: 1000 });
        wrapper.process.kill();
        throw new Error('Should have thrown timeout error');
    } catch (error) {
        if (!error.message.includes('Adaptive timeout')) {
            wrapper.process.kill();
            throw new Error('Expected adaptive timeout error, got: ' + error.message);
        }
        wrapper.process.kill();
        console.log('  ✓ Timeout error thrown correctly\n');
    }
}

async function testFireAndForget() {
    console.log('Test 4: Fire-and-forget message');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker' });

    wrapper.message('notify', { status: 'test' });

    await new Promise(resolve => setTimeout(resolve, 100));

    wrapper.process.kill();
    console.log('  ✓ Fire-and-forget message sent\n');
}

async function testInfiniteWait() {
    console.log('Test 5: Infinite wait (no timeout)');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker' });

    const result = await wrapper.request('instant', { value: 42 });

    if (result.type !== 'instant-response' || result.value !== 42) {
        throw new Error('Instant test failed');
    }

    wrapper.process.kill();
    console.log('  ✓ Request without timeout works\n');
}

async function testDefaultTimeouts() {
    console.log('Test 6: Default timeouts from constructor');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, {
        id: 'test-worker',
        adaptiveTimeoutMs: 5000,
        hardTimeoutMs: 10000
    });

    // Uses default adaptive timeout (5s)
    const result1 = await wrapper.request('slow', { delay: 2000 });
    if (result1.type !== 'slow-response') {
        throw new Error('Default timeout test failed');
    }

    // Override default timeout with specific value
    const result2 = await wrapper.request('instant', { value: 123 }, {
        adaptiveTimeoutMs: 1000
    });
    if (result2.type !== 'instant-response' || result2.value !== 123) {
        throw new Error('Override timeout test failed');
    }

    // Disable timeout with null (infinite wait)
    const result3 = await wrapper.request('instant', { value: 456 }, {
        adaptiveTimeoutMs: null
    });
    if (result3.type !== 'instant-response' || result3.value !== 456) {
        throw new Error('Disable timeout with null test failed');
    }

    // Disable timeout with Infinity (infinite wait)
    const result4 = await wrapper.request('instant', { value: 789 }, {
        adaptiveTimeoutMs: Infinity
    });
    if (result4.type !== 'instant-response' || result4.value !== 789) {
        throw new Error('Disable timeout with Infinity test failed');
    }

    wrapper.process.kill();
    console.log('  ✓ Default timeouts work correctly\n');
}

async function testWorkerToParent() {
    console.log('Test 7: Worker-to-Parent request');

    const { IPCWrapper } = await import('../dist/index.js');
    const worker = fork(join(__dirname, 'worker.js'));
    const wrapper = new IPCWrapper(worker, { id: 'test-worker', adaptiveTimeoutMs: 5000 });

    // Setup parent responder to handle requests from worker
    const { IPCResponder } = await import('../dist/index.js');
    const parentResponder = new IPCResponder(worker, { pingIntervalMs: 1000 });
    parentResponder.onRequest('getDataFromParent', (message) => {
        return {
            type: 'parent-data',
            data: `Parent data for ${message.workerId}`
        };
    });

    // Request worker to send request back to parent
    const result = await wrapper.request('requestFromParent', { workerId: 'worker-1' }, { adaptiveTimeoutMs: 5000 });

    if (result.type !== 'worker-received-parent-data' || !result.parentData) {
        throw new Error('Worker-to-parent test failed');
    }

    wrapper.process.kill();
    console.log('  ✓ Worker-to-parent request works\n');
}

runTests();
