/** Universal IPC request system for inter-process communication */

import type { ChildProcess } from 'child_process';
import type { Worker } from 'worker_threads';

/** Supported process types for IPC communication */
export type IPCProcess = ChildProcess | Worker | NodeJS.Process;

/** Base interface for any IPC message with requestId */
export interface IPCMessage {
    type: string;
    requestId?: string;
    [key: string]: any;
}

/** Options for request */
export interface RequestOptions {
    adaptiveTimeoutMs?: number | null; // Adaptive timeout in ms (default: no timeout, waits indefinitely). null/Infinity = infinite wait
    hardTimeoutMs?: number | null;      // Hard timeout limit (optional). null/Infinity = infinite wait
}

/** Options for IPCWrapper constructor */
export interface IPCWrapperOptions {
    id?: string;                        // Optional identifier (default: 'NOID')
    adaptiveTimeoutMs?: number | null;  // Default adaptive timeout for all requests
    hardTimeoutMs?: number | null;      // Default hard timeout for all requests
}

/** Options for IPCResponder constructor */
export interface IPCResponderOptions {
    pingIntervalMs?: number | null;     // Ping interval in ms (null/0 = disable ping)
}

/** Helper to send message to any supported process type */
function sendToProcess(process: IPCProcess, message: any): void {
    if ('send' in process && typeof process.send === 'function') {
        process.send(message);
    } else if ('postMessage' in process && typeof process.postMessage === 'function') {
        process.postMessage(message);
    }
}

/** IPC request manager with adaptive and hard timeout support */
export class IPCManager {
    private pendingRequests = new Map<string, {
        resolve: (data: any) => void;
        reject: (error: Error) => void;
        adaptiveTimeout?: NodeJS.Timeout;
        adaptiveTimeoutMs?: number;
        hardTimeout?: NodeJS.Timeout;
    }>();

    /** Send request and await response */
    async request<TResponse = any, TProcess extends IPCProcess = IPCProcess>(
        process: TProcess,
        type: string,
        data?: any,
        options: RequestOptions = {}
    ): Promise<TResponse> {
        const { adaptiveTimeoutMs, hardTimeoutMs } = options;

        const requestId = this.generateRequestId();

        return new Promise((resolve, reject) => {
            const pending: {
                resolve: (data: any) => void;
                reject: (error: Error) => void;
                adaptiveTimeout?: NodeJS.Timeout;
                adaptiveTimeoutMs?: number;
                hardTimeout?: NodeJS.Timeout;
            } = {
                resolve,
                reject,
            };

            if (adaptiveTimeoutMs !== undefined && adaptiveTimeoutMs !== null && isFinite(adaptiveTimeoutMs)) {
                pending.adaptiveTimeoutMs = adaptiveTimeoutMs;
                pending.adaptiveTimeout = this.createAdaptiveTimeout(requestId, adaptiveTimeoutMs, reject);
            }

            if (hardTimeoutMs !== undefined && hardTimeoutMs !== null && isFinite(hardTimeoutMs)) {
                pending.hardTimeout = setTimeout(() => {
                    this.cleanup(requestId);
                    reject(new Error(`Hard timeout: request ${requestId} exceeded ${hardTimeoutMs}ms`));
                }, hardTimeoutMs);
            }

            this.pendingRequests.set(requestId, pending);

            sendToProcess(process, { type, requestId, data });
        });
    }

    /** Handle incoming message (response or ping) */
    handleMessage(message: IPCMessage): boolean {
        const { requestId, type } = message;
        if (!requestId) return false;

        const pending = this.pendingRequests.get(requestId);
        if (!pending) return false;

        if (type === 'ping') {
            if (pending.adaptiveTimeout && pending.adaptiveTimeoutMs !== undefined) {
                clearTimeout(pending.adaptiveTimeout);
                pending.adaptiveTimeout = this.createAdaptiveTimeout(
                    requestId,
                    pending.adaptiveTimeoutMs,
                    pending.reject
                );
            }
            return true;
        }

        this.cleanup(requestId);
        pending.resolve(message.data);
        return true;
    }

    private createAdaptiveTimeout(
        requestId: string,
        ms: number,
        reject: (error: Error) => void
    ): NodeJS.Timeout {
        return setTimeout(() => {
            this.cleanup(requestId);
            reject(new Error(`Adaptive timeout: request ${requestId} exceeded ${ms}ms without processing signal`));
        }, ms);
    }

    private cleanup(requestId: string): void {
        const pending = this.pendingRequests.get(requestId);
        if (pending) {
            if (pending.adaptiveTimeout) clearTimeout(pending.adaptiveTimeout);
            if (pending.hardTimeout) clearTimeout(pending.hardTimeout);
            this.pendingRequests.delete(requestId);
        }
    }

    private generateRequestId(): string {
        return `req_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    }
}

/** Wrapper for IPC process communication with convenient API for requests */
export class IPCWrapper<T extends IPCProcess = IPCProcess> {
    private ipcManager = new IPCManager();
    private defaultAdaptiveTimeoutMs?: number;
    private defaultHardTimeoutMs?: number;
    /** Identifier for user-side tracking (default: 'NOID') */
    public readonly id: string;

    constructor(
        public process: T,
        options?: IPCWrapperOptions
    ) {
        this.id = options?.id ?? 'NOID';
        if (options?.adaptiveTimeoutMs !== undefined && options?.adaptiveTimeoutMs !== null) {
            this.defaultAdaptiveTimeoutMs = options.adaptiveTimeoutMs;
        }
        if (options?.hardTimeoutMs !== undefined && options?.hardTimeoutMs !== null) {
            this.defaultHardTimeoutMs = options.hardTimeoutMs;
        }

        this.process.on('message', (msg: IPCMessage) => {
            this.ipcManager.handleMessage(msg);
        });
    }

    /** Send request and await response */
    async request<T = any>(
        type: string,
        data?: any,
        options?: RequestOptions
    ): Promise<T> {
        let adaptiveTimeoutMs = options?.adaptiveTimeoutMs;
        let hardTimeoutMs = options?.hardTimeoutMs;

        // Handle null and Infinity as "no timeout"
        if (adaptiveTimeoutMs === null || adaptiveTimeoutMs === Infinity) {
            adaptiveTimeoutMs = undefined;
        } else if (adaptiveTimeoutMs === undefined) {
            // Use default if not specified in options
            adaptiveTimeoutMs = this.defaultAdaptiveTimeoutMs;
        }

        if (hardTimeoutMs === null || hardTimeoutMs === Infinity) {
            hardTimeoutMs = undefined;
        } else if (hardTimeoutMs === undefined) {
            hardTimeoutMs = this.defaultHardTimeoutMs;
        }

        const requestOptions: RequestOptions = {};
        if (adaptiveTimeoutMs !== undefined) {
            requestOptions.adaptiveTimeoutMs = adaptiveTimeoutMs;
        }
        if (hardTimeoutMs !== undefined) {
            requestOptions.hardTimeoutMs = hardTimeoutMs;
        }

        return this.ipcManager.request<T>(this.process, type, data, requestOptions);
    }

    /** Send regular message (not a request) */
    send(message: any): void {
        sendToProcess(this.process, message);
    }

    /** Send typed message by type and data */
    message(type: string, data?: any): void {
        sendToProcess(this.process, { type, data });
    }
}

/**
 * IPC message handler on the Worker process side
 * Automatically sends ping for requests with requestId (if pingIntervalMs is set)
 */
export class IPCResponder<T extends IPCProcess = IPCProcess> {
    private requestHandlers = new Map<string, (message: IPCMessage) => any>();
    private messageHandlers = new Map<string, (message: any) => any>();
    private pingIntervalMs?: number;

    constructor(
        public process: T,
        options?: IPCResponderOptions
    ) {
        if (options?.pingIntervalMs !== undefined && options?.pingIntervalMs !== null) {
            this.pingIntervalMs = options.pingIntervalMs;
        }

        this.process.on('message', (msg: any) => {
            if (msg.requestId) {
                void this.handleRequest(msg);
            } else {
                void this.handleMessage(msg);
            }
        });
    }

    /** Register IPC request handler (Request-Response with ping) */
    onRequest(type: string, handler: (message: IPCMessage) => any): this {
        this.requestHandlers.set(type, handler);
        return this;
    }

    /** Register regular message handler (Fire-and-forget) */
    onMessage(type: string, handler: (message: any) => any): this {
        this.messageHandlers.set(type, handler);
        return this;
    }

    /** Remove request handler */
    offRequest(type: string): this {
        this.requestHandlers.delete(type);
        return this;
    }

    /** Remove message handler */
    offMessage(type: string): this {
        this.messageHandlers.delete(type);
        return this;
    }

    private async handleRequest(message: IPCMessage): Promise<void> {
        const handler = this.requestHandlers.get(message.type);
        if (!handler) return;

        let interval: NodeJS.Timeout | undefined;

        if (this.pingIntervalMs !== undefined && this.pingIntervalMs > 0) {
            interval = setInterval(() => {
                sendToProcess(this.process, { type: 'ping', requestId: message.requestId });
            }, this.pingIntervalMs);
        }

        try {
            const result = await Promise.resolve(handler(message.data));
            sendToProcess(this.process, { type: 'response', data: result, requestId: message.requestId });
        } finally {
            if (interval) clearInterval(interval);
        }
    }

    private async handleMessage(message: any): Promise<void> {
        const handler = this.messageHandlers.get(message.type);
        if (!handler) return;
        await Promise.resolve(handler(message.data));
    }
}
