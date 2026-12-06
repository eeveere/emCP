import { type AsyncResult } from '../result/index.js';
import type { WorkflowData, WorkflowDefinition, WorkflowEngineOptions, WorkflowRunOptions, WorkflowRunResult, WorkflowSubscriber } from './types.js';
export declare class WorkflowEngine {
    private readonly definition;
    private readonly options;
    private readonly subscribers;
    private readonly lock;
    constructor(definition: WorkflowDefinition, options?: WorkflowEngineOptions);
    subscribe(subscriber: WorkflowSubscriber): () => void;
    run(input?: WorkflowData, runOptions?: WorkflowRunOptions): AsyncResult<WorkflowRunResult>;
    private executeTask;
    private invokeTask;
    private finishTaskError;
    private successHooks;
    private errorHooks;
    private notify;
}
export declare function defineWorkflow(definition: WorkflowDefinition): WorkflowDefinition;
export declare function runWorkflow(definition: WorkflowDefinition, input?: WorkflowData, options?: WorkflowEngineOptions & WorkflowRunOptions): AsyncResult<WorkflowRunResult>;
//# sourceMappingURL=engine.d.ts.map