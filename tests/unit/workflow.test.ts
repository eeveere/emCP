import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import {
  ApplicationError,
  DuplicateWorkflowTaskError,
  err,
  InvalidWorkflowInputError,
  InvalidWorkflowTaskOutputError,
  KeyedLock,
  MissingWorkflowDependencyError,
  ok,
  UndeclaredWorkflowOutputError,
  validateWorkflow,
  WorkflowCycleError,
  WorkflowEngine,
  type WorkflowTask,
} from '../../src/core/index.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return {
    promise,
    resolve: (value: T) => resolve?.(value),
  };
}

function noOutputTask(id: string, dependencies?: readonly string[]): WorkflowTask {
  return {
    id,
    ...(dependencies ? { dependencies } : {}),
    run: () => ok(undefined),
  };
}

describe('workflow validation and execution', () => {
  it('returns typed validation failures before executing any task', async () => {
    let executionCount = 0;
    const duplicateTask: WorkflowTask = {
      id: 'duplicate',
      run: () => {
        executionCount += 1;
        return ok(undefined);
      },
    };
    const result = await new WorkflowEngine({
      tasks: [duplicateTask, duplicateTask],
    }).run();
    expect(!result.ok && result.error).toBeInstanceOf(DuplicateWorkflowTaskError);
    expect(executionCount).toBe(0);

    const missing = validateWorkflow({ tasks: [noOutputTask('a', ['missing'])] });
    expect(!missing.ok && missing.error).toBeInstanceOf(MissingWorkflowDependencyError);

    const cycle = validateWorkflow({
      tasks: [noOutputTask('a', ['b']), noOutputTask('b', ['a'])],
    });
    expect(!cycle.ok && cycle.error).toBeInstanceOf(WorkflowCycleError);
  });

  it('rejects undeclared outputs and invokes hooks in task-then-global order', async () => {
    const order: string[] = [];
    const engine = new WorkflowEngine({
      id: 'hook-order',
      hooks: {
        onSuccess: ({ taskId }) => {
          order.push(`global-success:${taskId}`);
        },
        onError: ({ taskId }) => {
          order.push(`global-error:${taskId}`);
        },
      },
      tasks: [
        {
          id: 'first',
          outputs: ['declared'],
          run: (context) => {
            expect('emit' in context).toBe(false);
            expect('errorMessage' in context).toBe(false);
            return ok({ declared: 1 });
          },
          onSuccess: ({ taskId }) => {
            order.push(`task-success:${taskId}`);
          },
        },
        {
          id: 'second',
          dependencies: ['first'],
          outputs: [],
          run: () => ok({ extra: undefined }),
          onError: ({ taskId }) => {
            order.push(`task-error:${taskId}`);
          },
        },
      ],
    });
    const result = await engine.run();
    expect(!result.ok && result.error).toBeInstanceOf(UndeclaredWorkflowOutputError);
    expect(order).toEqual([
      'task-success:first',
      'global-success:first',
      'task-error:second',
      'global-error:second',
    ]);
  });

  it('dispatches subscribers without awaiting or trusting them', async () => {
    const subscriberStarted = deferred();
    const releaseSubscriber = deferred();
    let subscriberCompleted = false;
    const engine = new WorkflowEngine(
      { tasks: [noOutputTask('only')] },
      {
        subscribers: [
          () => {
            throw new Error('subscriber throw');
          },
          () => Promise.reject(new Error('subscriber rejection')),
          async (event) => {
            if (event.type !== 'workflow-succeeded') return;
            subscriberStarted.resolve();
            await releaseSubscriber.promise;
            subscriberCompleted = true;
          },
        ],
      },
    );

    await expect(engine.run()).resolves.toMatchObject({ ok: true });
    await subscriberStarted.promise;
    expect(subscriberCompleted).toBe(false);
    releaseSubscriber.resolve();
    await setImmediate();
    expect(subscriberCompleted).toBe(true);
  });

  it('detaches nested subscriber data from dependent task state', async () => {
    let observed = '';
    const engine = new WorkflowEngine(
      {
        tasks: [
          {
            id: 'producer',
            outputs: ['shared'],
            run: () => ok({ shared: { state: 'original' } }),
          },
          {
            id: 'consumer',
            dependencies: ['producer'],
            run: async (context) => {
              await setImmediate();
              observed = context.get<{ state: string }>('shared')?.state ?? '';
              return ok(undefined);
            },
          },
        ],
      },
      {
        subscribers: [
          (event) => {
            if (event.type !== 'task-succeeded' || event.taskId !== 'producer') return;
            const shared = event.output.shared as { state: string };
            shared.state = 'subscriber-mutated';
          },
        ],
      },
    );
    const result = await engine.run();
    expect(result.ok).toBe(true);
    expect(observed).toBe('original');
    if (result.ok) {
      expect((result.value.outputs.shared as { state: string }).state).toBe('original');
    }
  });

  it('detaches subscriber errors without losing their public classification', async () => {
    const original = new ApplicationError('task failed', 'workflow.custom_failure', {
      task: 'failing',
    });
    const observedFailure = deferred<Error>();
    const engine = new WorkflowEngine(
      {
        tasks: [{ id: 'failing', run: () => err(original) }],
      },
      {
        subscribers: [
          (event) => {
            if (event.type === 'task-failed') observedFailure.resolve(event.error);
          },
        ],
      },
    );

    const result = await engine.run();
    expect(result.ok).toBe(false);
    const observed = await observedFailure.promise;
    expect(observed).not.toBe(original);
    expect(observed).toBeInstanceOf(ApplicationError);
    expect((observed as ApplicationError).code).toBe('workflow.custom_failure');
    expect((observed as ApplicationError).details).toEqual({ task: 'failing' });
  });

  it('contains hostile inputs and task outputs inside typed Result failures', async () => {
    const hostileInput = new Proxy<Record<string, unknown>>(
      {},
      {
        ownKeys: () => {
          throw new Error('hostile input');
        },
      },
    );
    const inputResult = await new WorkflowEngine({ tasks: [] }).run(hostileInput);
    expect(!inputResult.ok && inputResult.error).toBeInstanceOf(InvalidWorkflowInputError);

    const hostileOutput = new Proxy<Record<string, unknown>>(
      {},
      {
        ownKeys: () => {
          throw new Error('hostile output');
        },
      },
    );
    const outputResult = await new WorkflowEngine({
      tasks: [{ id: 'hostile', outputs: [], run: () => ok(hostileOutput) }],
    }).run();
    expect(!outputResult.ok && outputResult.error).toBeInstanceOf(InvalidWorkflowTaskOutputError);
  });
});

describe('KeyedLock', () => {
  it('serializes the same key and releases it after failure', async () => {
    const lock = new KeyedLock();
    const firstEntered = deferred();
    const releaseFirst = deferred();
    let secondEntered = false;
    const first = lock.runExclusive('same', async () => {
      firstEntered.resolve();
      await releaseFirst.promise;
      return 'first';
    });
    await firstEntered.promise;
    const second = lock.runExclusive('same', () => {
      secondEntered = true;
      return Promise.resolve('second');
    });
    await Promise.resolve();
    expect(secondEntered).toBe(false);
    releaseFirst.resolve();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);

    await expect(
      lock.runExclusive('failure', () => Promise.reject(new Error('expected'))),
    ).rejects.toThrow('expected');
    await expect(lock.runExclusive('failure', () => Promise.resolve('released'))).resolves.toBe(
      'released',
    );
    expect(lock.activeKeyCount).toBe(0);
  });

  it('allows distinct keys to overlap', async () => {
    const lock = new KeyedLock();
    const bothEntered = deferred();
    const release = deferred();
    let active = 0;
    let maximumActive = 0;
    const operation = (key: string) =>
      lock.runExclusive(key, async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        if (active === 2) bothEntered.resolve();
        await release.promise;
        active -= 1;
      });
    const first = operation('one');
    const second = operation('two');
    await bothEntered.promise;
    expect(maximumActive).toBe(2);
    release.resolve();
    await Promise.all([first, second]);

    const failureResult = await lock.runExclusiveResult('result', () =>
      Promise.resolve(err(new Error('x'))),
    );
    expect(failureResult.ok).toBe(false);
    await expect(lock.runExclusive('result', () => Promise.resolve('available'))).resolves.toBe(
      'available',
    );
  });
});
